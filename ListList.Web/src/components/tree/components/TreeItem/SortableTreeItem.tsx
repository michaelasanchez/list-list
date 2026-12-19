import { AnimateLayoutChanges, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CSSProperties, MouseEvent } from 'react';

import { Guid } from '../../../../contracts';
import { iOS } from '../../utilities';
import { TreeItem, TreeItemProps } from './TreeItem';

interface Props extends TreeItemProps {
  id: Guid;
}

const animateLayoutChanges: AnimateLayoutChanges = ({
  isSorting,
  wasDragging,
}) => (isSorting || wasDragging ? false : true);

export function SortableTreeItem({ id, depth, ...props }: Props) {
  const {
    attributes,
    isDragging,
    isSorting,
    listeners,
    setDraggableNodeRef,
    setDroppableNodeRef,
    transform,
    transition,
  } = useSortable({
    id,
    animateLayoutChanges,
  });
  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
  };
  const handleProps = {
    ...attributes,
    ...listeners,
    ...(props.pending
      ? {
          // Keep the draft editor focused so starting a drag doesn't save it on blur.
          onMouseDown: (event: MouseEvent<HTMLButtonElement>) =>
            event.preventDefault(),
        }
      : {}),
  };

  return (
    <TreeItem
      ref={setDraggableNodeRef}
      wrapperRef={setDroppableNodeRef}
      style={style}
      depth={depth}
      ghost={isDragging}
      disableSelection={iOS}
      disableInteraction={isSorting}
      handleProps={handleProps}
      {...props}
    />
  );
}
