import { parse as parseToml, stringify as stringifyToml } from 'smol-toml';
import { parseDocument, stringify as stringifyYaml } from 'yaml';

import type { SecurityConfig } from '../../shared/contracts/index.js';
import { isRecord } from '../utils/values.js';

export const REDACTED = '***REDACTED***';
// Keep compound auth fields such as OAuth and BasicAuth while allowing author metadata.
const secretKey = /token|secret|password|passwd|(?:^|[_-])key(?:$|[_-])|(?:api|access|client|private|signing)[_-]?key|auth(?!or$)|bearer|cookie|credential/i;
const blockNames = ['env', 'headers', 'http_headers', 'httpheaders', 'env_http_headers', 'auth', 'credentials'];
const tokenPattern = /\b(?:sk-[\w-]+|gh[pousr]_[\w-]+|github_pat_[\w-]+|ctx7sk-[\w-]+|Bearer[ \t]+[A-Za-z0-9._~+/-]+=*|Basic[ \t]+[A-Za-z0-9+/=]{8,}|AIza[\w-]+|xox[baprs]-[\w-]+)|[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"?#]*:[^\s/@'"?#]+@[^\s'"]+/gi;
const structureLimit = 64;

export function maskTokenText(text: string): string {
  return text.replace(tokenPattern, REDACTED);
}

// Scenario highlights are short public labels. Reject an unsafe label in full.
export function isPublicLabel(text: string): boolean {
  if (maskTokenText(text) !== text || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}=]|:\/\//u.test(text)) return false;
  for (const match of text.matchAll(/([\w.-]+)['"]?\s*:/g)) {
    if (secretKey.test(match[1]) || blockNames.includes(match[1].toLowerCase())) return false;
  }
  return true;
}

function sensitiveUrl(value: string) {
  try {
    const url = new URL(value);
    return Boolean(url.username || url.password || url.search || url.hash);
  } catch {
    return true;
  }
}

export function parseStructured(text: string, extension: string): unknown {
  const clean = text.replace(/^\uFEFF/, '');
  if (extension === '.toml') return parseToml(clean, { unsafeKeyBehaviour: 'throw', integersAsBigInt: 'asNeeded' });
  if (extension === '.json') return JSON.parse(clean);
  const document = parseDocument(clean, { prettyErrors: false, stringKeys: true });
  if (document.errors.length || document.warnings.length) throw new Error('Invalid YAML.');
  return document.toJS({ maxAliasCount: 0 });
}

export function createRedactor(security: SecurityConfig) {
  const configuredSecret = new RegExp(security.secretKeyPattern, 'i');
  const blocks = new Set([...blockNames, ...security.redactBlocks].map(name => name.toLowerCase()));
  const sensitiveKey = (name: string) =>
    blocks.has(name.toLowerCase()) || secretKey.test(name) || configuredSecret.test(name);

  // Keep the safe command prefix. Shell quoting, escapes and nested commands
  // make the end of a secret value ambiguous, so omit the rest of the command.
  function maskCommandTail(text: string, mask: () => string) {
    let end = text.length;
    for (const match of text.matchAll(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"<>]+/gi)) {
      if (sensitiveUrl(match[0])) {
        end = match.index;
        break;
      }
    }
    const options = /(^|[\s;&|('"`])(?:(?:--?|\/)([\w.-]+)['"]?(?=[\s=:])|(env\s+['"]?|\$env:)?(?:\$(?:(?:script|global|local):)?)?([\w.-]+)['"]?\s*[:=])/gi;
    for (const match of text.matchAll(options)) {
      const [, separator, flag, env, assignment] = match;
      if (match.index >= end) break;
      if (env || sensitiveKey(flag ?? assignment)) return text.slice(0, match.index + separator.length) + mask();
    }
    return end === text.length ? text : text.slice(0, end) + mask();
  }

  function redactValue(input: unknown) {
    let count = 0;
    const mask = () => {
      count++;
      return REDACTED;
    };

    function visit(value: unknown, depth: number, field = ''): unknown {
      if (depth > structureLimit) throw new Error('Structured text nesting limit exceeded.');
      if (field === 'args' && !Array.isArray(value)) return mask();
      if (Array.isArray(value)) {
        if (field === 'args') return value.map(argument => {
          // Positional arguments and flag values may carry credentials with any prefix.
          if (typeof argument !== 'string' || !/^--?[a-z][a-z0-9_.-]*$/i.test(argument)
            || sensitiveKey(argument) || maskTokenText(argument) !== argument) return mask();
          return argument;
        });
        return value.map(item => visit(item, depth + 1));
      }
      if (isRecord(value)) {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => {
          if (maskTokenText(key) !== key) return [mask(), REDACTED];
          return [key, sensitiveKey(key) ? mask() : visit(item, depth + 1, key.toLowerCase())];
        }));
      }
      if (typeof value !== 'string') return value;
      if (maskTokenText(value) !== value) return mask();
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && sensitiveUrl(value)) return mask();
      return field === 'command' ? maskCommandTail(value, mask) : value;
    }

    return { value: visit(input, 0), count };
  }

  function redactText(text: string, extension: string) {
    if (['.json', '.toml', '.yaml', '.yml'].includes(extension)) {
      try {
        const { value, count } = redactValue(parseStructured(text, extension));
        const content = extension === '.toml' ? stringifyToml(value)
          : extension === '.json' ? JSON.stringify(value, null, 2) + '\n'
            : stringifyYaml(value);
        return { content, count };
      } catch {
        return { content: REDACTED, count: 1 };
      }
    }

    let count = 0;
    const content = text.split('\n').map(line => {
      const assignment = /^\s*(?:(?:export|set|local|readonly|declare(?:\s+-[a-z]+)*)\s+)?(?:\$(?:(?:env|script|global|local):)?)?['"]?([\w.-]+)['"]?\s*[:=]/i.exec(line);
      if (assignment && sensitiveKey(assignment[1])) {
        count++;
        return REDACTED;
      }
      const mask = () => {
        count++;
        return REDACTED;
      };
      return maskCommandTail(line, mask).replace(tokenPattern, mask);
    }).join('\n');
    return { content, count };
  }

  return { redactText, redactValue };
}

export type Redactor = ReturnType<typeof createRedactor>;
