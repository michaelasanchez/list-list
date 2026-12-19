import { filter, map } from 'lodash';
import { AppState } from '.';
import { ApiNode, ApiNodeCreation, ApiPartition } from '../../contracts';
import { ListItemMapper } from '../../mappers';
import { Node, Partition } from '../../models';

export enum AppStateActionType {
  CancelHeaderCreate,
  CancelItemCreate,
  FinalizeHeaderDelete,
  FinalizeItemCreate,
  InitiateHeaderCreate,
  InitiateItemCreate,
  MovePendingItem,
  SetHeader,
  SetHeaders,
  SetDirectChildren,
  SetItem,
  SetLoading,
  SetSyncing,
  RemapExpandedId,
  ToggleExpanded,
}

export type NodePath = number[];

export const newNodeId = 'new-node-id';

export interface AppStateAction {
  type: AppStateActionType;
  asChild?: boolean;
  creation?: ApiNodeCreation;
  partition?: ApiPartition;
  partitionId?: string | null;
  parentId?: string | null;
  headers?: ApiPartition[];
  loading?: boolean;
  syncing?: boolean;
  index?: number;
  node?: ApiNode;
  nodes?: ApiNode[];
  nodeId?: string | null;
  replacementId?: string;
  beforeId?: string | null;
}

export const AppStateReducer = (
  state: AppState,
  action: AppStateAction,
): AppState => {
  switch (action.type) {
    case AppStateActionType.CancelHeaderCreate: {
      return {
        ...state,
        partitions: state.partitions.filter((h) => h.id != newNodeId),
      };
    }
    case AppStateActionType.CancelItemCreate: {
      return {
        ...state,
        partitions: state.partitions.map((h) =>
          h.id == action.partitionId
            ? { ...h, nodes: h.nodes.filter((i) => i.id != newNodeId) }
            : h,
        ),
      };
    }
    // Found this to be the culprit in an animation stutter
    // case AppStateActionType.FinalizeHeaderCreate: {
    //   return { ...state, headers: state.headers.filter((h) => !h.pending) };
    // }
    case AppStateActionType.FinalizeItemCreate: {
      return {
        ...state,
        partitions: state.partitions.map((h) =>
          h.id == action.partitionId
            ? { ...h, nodes: h.nodes.filter((i) => !i.pending) }
            : h,
        ),
      };
    }
    case AppStateActionType.InitiateHeaderCreate: {
      if (state.partitions.some((h) => h.id == newNodeId)) {
        return state;
      }

      const index = Math.max(
        0,
        Math.min(action.index ?? state.partitions.length, state.partitions.length),
      );
      const pendingHeader: Partition = {
        id: newNodeId,
        order: index,
        checklist: false,
        complete: false,
        owned: true,
        readonly: false,
        label: '',
        description: '',
        nodes: [],
        shareLinks: [],
        pending: true,
        tokens: null,
      };

      const partitions = [...state.partitions];
      partitions.splice(index, 0, pendingHeader);

      return {
        ...state,
        partitions,
      };
    }
    case AppStateActionType.FinalizeHeaderDelete: {
      return {
        ...state,
        partitions: state.partitions.filter((h) => h.id != action.partitionId),
      };
    }
    case AppStateActionType.InitiateItemCreate: {
      if (!action.partitionId) {
        console.error(
          `AppStateActionType.InitiateItemCreate - action.headerId is required.`,
        );

        return state;
      }

      const partitions = state.partitions.map((header) => ({
        ...header,
        nodes: header.nodes.filter((item) => !item.pending),
      }));
      const activeHeader = partitions.find(
        (h) => h.id == action.partitionId,
      );

      if (!activeHeader) {
        console.error(
          `AppStateActionType.InitiateItemCreate - Partition with id ${action.partitionId} not found in state.headers`,
        );

        return state;
      }

      const itemIndex = activeHeader.nodes.findIndex(
        (i) => i.id == action.nodeId,
      );
      const item = activeHeader.nodes[itemIndex];
      const nodes = [...activeHeader.nodes];

      const pending: Node = {
        id: newNodeId,
        label: '',
        description: '',
        complete: false,
        checklist: false,
        completedOn: '',
        depth: item ? item.depth + (action.asChild ? 1 : 0) : 0,
        index: 0,
        partitionId: action.partitionId,
        isParent: false,
        childCount: 0,
        childrenIds: [],
        descendantCount: 0,
        expanded: false,
        pending: true,
        parentId: action.asChild ? (item?.id ?? null) : (item?.parentId ?? null),
      };

      if (itemIndex < 0) {
        nodes.push(pending);
      } else {
        nodes.splice(itemIndex, 0, pending);
      }

      return {
        ...state,
        partitions: partitions.map((h) =>
          h.id == action.partitionId
            ? { ...h, nodes }
            : h,
        ),
      };
    }
    case AppStateActionType.MovePendingItem: {
      if (!action.nodeId) return state;

      const pendingPartition = state.partitions.find(
        (partition) => partition.id === action.nodeId && partition.pending,
      );
      if (pendingPartition) {
        const partitions = state.partitions.filter(
          (partition) => partition.id !== action.nodeId,
        );
        const beforeIndex =
          action.beforeId == null
            ? -1
            : partitions.findIndex(
                (partition) => partition.id === action.beforeId,
              );
        const insertIndex =
          beforeIndex < 0 ? partitions.length : beforeIndex;

        return {
          ...state,
          partitions: [
            ...partitions.slice(0, insertIndex),
            pendingPartition,
            ...partitions.slice(insertIndex),
          ],
        };
      }

      const owner = state.partitions.find((partition) =>
        partition.nodes.some(
          (node) => node.id === action.nodeId && node.pending,
        ),
      );
      if (!owner) return state;

      const nodes = owner.nodes.filter((node) => node.id !== action.nodeId);
      const parent = action.parentId
        ? nodes.find((node) => node.id === action.parentId)
        : undefined;
      const pendingNode = owner.nodes.find(
        (node) => node.id === action.nodeId,
      );
      if (!pendingNode || (action.parentId && !parent)) return state;
      const movedNode: Node = {
        ...pendingNode,
        parentId: parent?.id ?? null,
        depth: parent ? parent.depth + 1 : 0,
      };
      const beforeIndex =
        action.beforeId == null
          ? -1
          : nodes.findIndex((node) => node.id === action.beforeId);
      let insertIndex = beforeIndex;

      if (insertIndex < 0 && parent) {
        const parentIndex = nodes.findIndex((node) => node.id === parent.id);
        insertIndex = parentIndex + 1;
        while (
          insertIndex < nodes.length &&
          nodes[insertIndex].depth > parent.depth
        ) {
          insertIndex++;
        }
      } else if (insertIndex < 0) {
        insertIndex = nodes.length;
      }

      nodes.splice(insertIndex, 0, movedNode);

      return {
        ...state,
        partitions: state.partitions.map((partition) =>
          partition.id === owner.id ? { ...partition, nodes } : partition,
        ),
      };
    }
    case AppStateActionType.SetHeader: {
      if (!action.partition?.id) {
        console.error(
          `AppStateActionType.SetHeader - action.header${action.partition ? '.id' : ''} is required.`,
        );

        return state;
      }

      const existingIndex = state.partitions.findIndex(
        (h) => h.id == action.partition!.id,
      );

      const mapped = ListItemMapper.mapHeader(action.partition, state.expanded);

      if (action.partition.token) {
        if (!state.tokens[action.partition.id]) {
          state.tokens[action.partition.id] = [action.partition.token];
        } else {
          const combined = [
            ...state.tokens[action.partition.id],
            action.partition.token,
          ];

          state.tokens[action.partition.id] = combined;
          mapped.tokens = combined;
        }
      }

      return {
        ...state,
        partitions:
          existingIndex >= 0
            ? map(state.partitions, (h) =>
                h.id == action.partition!.id ? mapped : h,
              )
            : [...state.partitions, mapped],
      };
    }
    case AppStateActionType.SetHeaders: {
      if (!action.headers) {
        console.error(
          `AppStateActionType.SetHeaders - action.headers is required.`,
        );

        return state;
      }

      const headers = ListItemMapper.mapHeaders(action.headers, state.expanded);

      return {
        ...state,
        partitions: headers,
      };
    }
    case AppStateActionType.SetItem: {
      if (!action.node) {
        console.error(`AppStateActionType.SetItem - action.item is required.`);

        return state;
      }

      const headers = state.partitions.map((h) =>
        h.id == action.node?.partitionId
          ? {
              ...h,
              nodes: h.nodes.map((i) =>
                i.id == action.node?.id
                  ? ListItemMapper.mapItem(action.node, state.expanded)
                  : i,
              ),
            }
          : h,
      );

      return {
        ...state,
        partitions: headers,
      };
    }
    case AppStateActionType.SetDirectChildren: {
      if (!action.partitionId || !action.nodes) {
        console.error(
          'AppStateActionType.SetDirectChildren - partitionId and nodes are required.',
        );

        return state;
      }

      const partition = state.partitions.find(
        (header) => header.id == action.partitionId,
      );
      if (!partition) return state;

      const updatedChildren = action.nodes.map((node, index) => ({
        ...ListItemMapper.mapItem(node, state.expanded),
        index,
      }));
      const updatedById = new Map(
        updatedChildren.map((node) => [node.id, node]),
      );
      const nodes = partition.nodes.map(
        (node) => updatedById.get(node.id) ?? node,
      );
      const childrenByParent = new Map<string, Node[]>();

      nodes.forEach((node) => {
        const key = node.parentId ?? '';
        const siblings = childrenByParent.get(key) ?? [];
        siblings.push(node);
        childrenByParent.set(key, siblings);
      });

      const orderedNodes: Node[] = [];
      const visited = new Set<string>();
      const appendChildren = (parentId: string | null) => {
        const children = childrenByParent.get(parentId ?? '') ?? [];

        children
          .map((node, position) => ({ node, position }))
          .sort(
            (left, right) =>
              left.node.index - right.node.index ||
              left.position - right.position,
          )
          .forEach(({ node }) => {
            if (visited.has(node.id)) return;

            visited.add(node.id);
            orderedNodes.push(node);
            appendChildren(node.id);
          });
      };

      appendChildren(null);
      nodes.forEach((node) => {
        if (!visited.has(node.id)) orderedNodes.push(node);
      });

      return {
        ...state,
        partitions: state.partitions.map((header) =>
          header.id == action.partitionId
            ? { ...header, nodes: orderedNodes }
            : header,
        ),
      };
    }
    case AppStateActionType.SetLoading: {
      if (action.loading == state.loading) return state;

      return {
        ...state,
        loading: action.loading ?? state.loading,
      };
    }
    case AppStateActionType.SetSyncing: {
      return {
        ...state,
        syncing: action.syncing ?? state.syncing,
      };
    }
    case AppStateActionType.ToggleExpanded: {
      if (!action.nodeId) return state;

      return {
        ...state,
        partitions: state.partitions.map((h) =>
          h.id == (action.partitionId ?? action.nodeId)
            ? {
                ...h,
                nodes: h.nodes.map((i) =>
                  i.id == action.nodeId ? { ...i, expanded: !i.expanded } : i,
                ),
              }
            : h,
        ),
        expanded: state.expanded.includes(action.nodeId)
          ? filter(state.expanded, (i) => i != action.nodeId)
          : [...state.expanded, action.nodeId],
      };
    }
    case AppStateActionType.RemapExpandedId: {
      if (!action.nodeId || !action.replacementId) return state;

      const wasExpanded = state.expanded.includes(action.nodeId);
      const expanded = state.expanded.filter((id) => id !== action.nodeId);

      if (wasExpanded && !expanded.includes(action.replacementId)) {
        expanded.push(action.replacementId);
      }

      return {
        ...state,
        expanded,
      };
    }
    default:
      return state;
  }
};
