import { useState, type DragEvent } from 'react';

const hasFiles = ({ dataTransfer }: DragEvent): boolean => dataTransfer.types.includes('Files');

/** Lets files be dropped anywhere on the element that gets `handlers`. Dragged text is left alone. */
export function useFileDrop(onDropFiles: (files: readonly File[]) => void) {
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const handlers = {
    onDragOver: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault(); // without this the browser refuses the drop
      event.dataTransfer.dropEffect = 'copy';
      setIsDraggingFiles(true);
    },
    onDragLeave: (event: DragEvent) => {
      const isStillInside = event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget);
      if (!isStillInside) setIsDraggingFiles(false);
    },
    onDrop: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setIsDraggingFiles(false);
      const files = [...event.dataTransfer.files];
      if (files.length > 0) onDropFiles(files);
    },
  };
  return { isDraggingFiles, handlers };
}
