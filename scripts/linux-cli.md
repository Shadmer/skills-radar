# Skills Radar для терминала Linux

Понадобится Node.js 20.12 или новее в PATH. Распакуйте архив и перейдите в его папку. Зависимости уже собраны. Команды завершаются после вывода результата. HTTP-сервер и графическая среда не требуются.

Флаг `--demo` выбирает [учебный пример](examples/starter/README.md) для одной команды. Он не использует личные настройки и несовместим с `--config-dir`. Уберите флаг, чтобы вернуться к своей библиотеке.

```sh
./launcher/radar --version
./launcher/radar --demo show project-check
./launcher/radar summary
./launcher/radar scenarios
./launcher/radar scenarios --mode setup
./launcher/radar scenarios --mode task --json
./launcher/radar skills
./launcher/radar search 3D
./launcher/radar --help
```

Для просмотра карточки укажите её имя или ID после `./launcher/radar show`. В списке сценариев `--mode setup` оставит настройки проекта, `--mode task` — разовые задачи. Без фильтра видны также сценарии без отметки.

Radar читает локальную библиотеку в `~/.agents/skills/` и ничего в ней не создаёт. Сценарий — это обычный `SKILL.md` с отметкой `metadata.radar-type: scenario`. [Справка по формату](resources/skills/kit-curator/references/format.md).

В архиве есть два помощника. Передайте локальному агенту полный путь к одной из инструкций и опишите задачу. Для разового запуска установка не нужна.

- [Разобрать входящие материалы](resources/skills/library-care/SKILL.md) поможет проверить архивы из `~/.agents/inbox/` перед добавлением в библиотеку.
- [Адаптировать скилл для Radar](resources/skills/kit-curator/SKILL.md) поможет перевести карточки, выбрать теги или оформить сценарий.

Для постоянного использования попросите агента подключить обоих помощников в `~/.agents/skills/radar/` и создать `~/.agents/inbox/`, если папки нет. Попросите проверить все категории и сохранить существующие версии без перезаписи.

Свои пути укажите в `radar.local.json` рядом с `radar.config.json`. Для другой папки конфигурации используйте `--config-dir <папка>`. Если при распаковке потерялись права на запуск, подойдёт `sh launcher/radar summary`.

Для скриптов есть `--json`. Код выхода 0 означает успех, 1 — ошибку, пустой поиск или неоднозначность, 2 — неверные аргументы. Лицензии приведены в `LICENSE` и `THIRD-PARTY-NOTICES.txt`.
