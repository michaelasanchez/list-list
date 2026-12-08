import classNames from 'classnames';
import React, { ActionDispatch } from 'react';
import { flattenTree, IconButton, removeChildrenOf } from '../../components';
import { TreeItems } from '../../components/tree/types';
import { AlertCreation } from '../../hooks';
import { AppStateActionType as ActionType, AppStateAction } from '../app';
import * as appStyles from '../app/App.module.scss';
import * as styles from './FloatingUi.module.scss';

export enum UiMode {
  Hidden,
  Default,
  Confirm,
}

interface FloatingUiProps {
  partitionId: string | null;
  selectedId: string | null;
  readonly: boolean;
  items: TreeItems | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  dispatch: ActionDispatch<[action: AppStateAction]>;
  showAlert: (creation: AlertCreation) => void;
}

const calcUiMode = (props: FloatingUiProps): UiMode => {
  if (props.partitionId) {
    return UiMode.Default;
  }

  return UiMode.Hidden;
};

export const FloatingUi: React.FC<FloatingUiProps> = (props) => {
  const mode = React.useMemo(() => calcUiMode(props), [props.partitionId]);

  const handleCreate = () => {
    const flattenedItems = flattenTree(props.items);
    const collapsedItemIds = flattenedItems
      .filter((i) => i.collapsed)
      .map((i) => i.id);
    const remaining = removeChildrenOf(flattenedItems, collapsedItemIds);
    const insertIndex = getInsertIndex(props.containerRef.current);
    const target = insertIndex === null ? null : remaining[insertIndex] ?? null;

    if (props.partitionId) {
      props.dispatch({
        type: ActionType.InitiateItemCreate,
        partitionId: props.partitionId,
        nodeId: target?.id ?? props.selectedId,
        asChild: !target && Boolean(props.selectedId),
      });
      return;
    }

    if (target && target.id !== target.data.partitionId) {
      props.dispatch({
        type: ActionType.InitiateItemCreate,
        partitionId: target.data.partitionId,
        nodeId: target.id,
        asChild: false,
      });
      return;
    }

    const partitionIndex = target
      ? props.items?.findIndex((item) => item.id === target.data.partitionId) ??
        -1
      : (props.items?.length ?? 0);

    props.dispatch({
      type: ActionType.InitiateHeaderCreate,
      index: partitionIndex >= 0 ? partitionIndex : (props.items?.length ?? 0),
    });
  };

  return (
    <div className={styles.FloatingUi}>
      <div
        className={classNames(styles.Layer, !props.readonly && styles.Active)}
      >
        <IconButton
          iconType="create"
          size="lg"
          variant="success"
          onClick={handleCreate}
        />
      </div>
      <div
        className={classNames(
          styles.Layer,
          mode == UiMode.Confirm && styles.Active,
        )}
      >
        <IconButton iconType="cancel" variant="danger" />
        <IconButton iconType="confirm" variant="success" size="lg" />
      </div>
    </div>
  );
};

function getInsertIndex(view: HTMLElement | null): number | null {
  if (!view) return null;

  const items = view.querySelectorAll<HTMLLIElement>(
    `.${appStyles.ViewContainer} li`,
  );

  const centerY = window.innerHeight / 2;

  for (let i = 0; i < items.length; i++) {
    const elRect = items[i].getBoundingClientRect();
    const bottom = elRect.bottom;

    if (centerY <= bottom) {
      return i;
    }
  }

  return items.length;
}
