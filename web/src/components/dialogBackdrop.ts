import { useRef, type MouseEvent, type PointerEvent } from 'react';

function isBackdropHit(event: {
  target: EventTarget | null;
  currentTarget: HTMLDialogElement;
  clientX: number;
  clientY: number;
}): boolean {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientX < rect.left
    || event.clientX > rect.right
    || event.clientY < rect.top
    || event.clientY > rect.bottom;
}

export function useDialogBackdrop(onDismiss: () => void) {
  const backdropDownRef = useRef(false);

  return {
    onPointerDown(event: PointerEvent<HTMLDialogElement>) {
      backdropDownRef.current = isBackdropHit(event);
    },
    onPointerCancel() {
      backdropDownRef.current = false;
    },
    onClick(event: MouseEvent<HTMLDialogElement>) {
      const startedOnBackdrop = backdropDownRef.current;
      backdropDownRef.current = false;
      if (startedOnBackdrop && isBackdropHit(event)) onDismiss();
    },
  };
}
