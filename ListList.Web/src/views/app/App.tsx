import * as React from 'react';
import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { Alert, Container, Form, Spinner } from 'react-bootstrap';
import { Router } from 'wouter';

import cn from 'classnames';
import {
  AppStateActionType as ActionType,
  AppState,
  AppStateReducer,
  newNodeId,
} from '.';
import {
  Breadcrumbs,
  CustomAction,
  MinimumLink,
  ShareModal,
} from '../../components';
import { ItemFeature } from '../../components/item-feature';
import { SlideTransition } from '../../components/slide-transition';
import {
  SortableTreeActions as Actions,
  SortableTree,
  TreeDropResult,
} from '../../components/tree/SortableTree';
import { TreeItem, TreeItems } from '../../components/tree/types';
import { ApiNodeCreation, ApiPartitionPut } from '../../contracts';
import {
  LocalStorageState,
  useAlerts,
  useAuth,
  useLocalStorage,
  useNavigationState,
  useTheme,
} from '../../hooks';
import { ViewMapper } from '../../mappers';
import { Node, Partition } from '../../models';
import {
  NodeApi,
  PartitionApi,
  ShareApi,
  Succeeded,
  TreeApi,
  TreeNodePlacementRequest,
  TreePartitionPlacementRequest,
} from '../../network';
import { config } from '../../shared';
import { Navbar } from '../Navbar';
import { SearchResult, SearchResults } from '../search';
import { FloatingUi } from '../ui';
import * as styles from './App.module.scss';

const themeKey = 'll-them';
const cacheKey = 'll-data';

function searchTree(items: TreeItems, query: string): SearchResult[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return [];

  const results: SearchResult[] = [];

  const visit = (nodes: TreeItem[], path: string[]) => {
    nodes.forEach((item) => {
      const { label, description, partitionId } = item.data;

      if (`${label}\n${description}`.toLowerCase().includes(normalizedQuery)) {
        results.push({
          id: item.id,
          partitionId,
          label,
          description,
          path,
        });
      }

      visit(item.children, [...path, label]);
    });
  };

  visit(items, []);
  return results;
}

const getDefaultAppState = (localStorage: LocalStorageState): AppState => {
  const defaultState = localStorage.exists()
    ? JSON.parse(localStorage.fetch()!)
    : {};

  return {
    syncing: true,
    loading: false,
    expanded: defaultState.expanded ?? [],
    tokens: {},
    partitions: defaultState.headers ?? [],
  };
};

export const App: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const authState = useAuth(config.clientId);
  const themeState = useTheme(themeKey);

  const localStorage = useLocalStorage(cacheKey);

  const [state, dispatch] = useReducer(AppStateReducer, null, () =>
    getDefaultAppState(localStorage),
  );

  const {
    navigate: navigateBase,
    setQueryParams,
    ...navState
  } = useNavigationState();

  const { AlertList, hideAlert, showAlert } = useAlerts();

  // TODO: finish implementing "tokens"
  // Keep local storage up-to-date
  useEffect(() => {
    const json = JSON.stringify({
      expanded: state.expanded,
      // tokens: state.tokens,
      headers: state.partitions,
    });
    localStorage.commit(json);
  }, [state.expanded, /*state.tokens,*/ state.partitions]);

  // Load/unload headers
  useEffect(() => {
    if (!authState.loading) {
      if (authState.user) {
        loadHeaders();
      } else {
        dispatch({ type: ActionType.SetHeaders, headers: [] });

        finishSyncing();
      }
    }
  }, [authState.loading, authState.user]);

  const navigate = useCallback(
    (token?: string, selectedId?: string) => {
      const parts = [token, selectedId].filter(Boolean);
      const route = parts.length ? parts.join('/') : '';

      navigateBase(`/${route}`);
    },
    [navigateBase],
  );

  const finishSyncing = () =>
    state.syncing &&
    dispatch({
      type: ActionType.SetSyncing,
      syncing: false,
    });

  const apis = useMemo(
    () => ({
      headerApi: new PartitionApi(),
      itemApi: new NodeApi(),
      shareApi: new ShareApi(),
      treeApi: new TreeApi(),
    }),
    [authState],
  );

  const loadHeaders = useCallback(async (): Promise<Succeeded> => {
    dispatch({ type: ActionType.SetLoading, loading: true });

    try {
      const headers = await apis.headerApi.GetAll();

      dispatch({ type: ActionType.SetLoading, loading: false });
      dispatch({ type: ActionType.SetHeaders, headers });

      return true;
    } catch {
      return false;
    } finally {
      finishSyncing();
    }
  }, [apis]);

  const loadHeader = useCallback(
    async (token: string): Promise<Succeeded> => {
      dispatch({ type: ActionType.SetLoading, loading: true });

      try {
        const header = await apis.headerApi.Get(token);

        dispatch({ type: ActionType.SetLoading, loading: false });
        dispatch({ type: ActionType.SetHeader, partition: header });

        return true;
      } catch {
        return false;
      } finally {
        finishSyncing();
      }
    },
    [apis],
  );

  const loadItem = useCallback(
    async (token: string, itemId: string): Promise<Succeeded> => {
      dispatch({ type: ActionType.SetLoading, loading: true });

      try {
        const item = await apis.itemApi.GetById(token, itemId);

        dispatch({ type: ActionType.SetLoading, loading: false });
        dispatch({ type: ActionType.SetItem, node: item });

        return true;
      } catch {
        return false;
      }
    },
    [apis],
  );

  const loadDirectChildren = useCallback(
    async (
      token: string,
      partitionId: string,
      parentId: string | null,
    ): Promise<Succeeded> => {
      dispatch({ type: ActionType.SetLoading, loading: true });

      try {
        const nodes = await apis.itemApi.GetDirectChildren(
          token,
          partitionId,
          parentId,
        );

        dispatch({
          type: ActionType.SetDirectChildren,
          partitionId,
          nodes,
        });

        return true;
      } catch {
        return false;
      } finally {
        dispatch({ type: ActionType.SetLoading, loading: false });
      }
    },
    [apis],
  );

  const createNode = useCallback(
    async (partitionId: string, raw: ApiNodeCreation): Promise<Succeeded> => {
      if (
        (raw.label && raw.label.trim().length > 0) ||
        (raw.description && raw.description.trim().length > 0)
      ) {
        const creation: ApiNodeCreation = {
          // ...raw,
          label: raw.label?.trim() ?? '',
          description: raw.description?.trim(),
          complete: raw.complete,
          overId: raw.overId,
          parentId: raw.parentId,
        };

        dispatch({ type: ActionType.SetLoading, loading: true });

        try {
          await apis.headerApi.CreateNode(partitionId, creation);

          // dispatch({ type: ActionType.FinalizeItemCreate, partitionId });
          dispatch({ type: ActionType.SetLoading, loading: true });

          loadHeader(partitionId);

          return true;
        } catch {
          return false;
        }
      } else {
        dispatch({ type: ActionType.CancelItemCreate });

        return false;
      }
    },
    [apis],
  );

  const current = React.useMemo(
    () =>
      ViewMapper.map(
        navState.token ?? null,
        navState.selectedId ?? null,
        state.partitions ?? [],
        state.expanded,
      ),
    [navState.token, navState.selectedId, state.partitions, state.expanded],
  );

  const searchResults = useMemo(
    () => searchTree(current.items ?? [], searchQuery),
    [current.items, searchQuery],
  );

  // Load header if not found from initial load
  useEffect(() => {
    if (!state.syncing && navState.token && !current.partitionId) {
      loadHeader(navState.token);
    }
  }, [current, state.syncing]);

  /* ACTIONS */
  const sharedActions = React.useMemo<Actions>(
    (): Actions => ({
      onCollapse: (partitionId, nodeId) => {
        dispatch({
          type: ActionType.ToggleExpanded,
          partitionId,
          nodeId,
        });
      },
      onNavigate: (partitionId, nodeId) => navigate(partitionId, nodeId),
      // Persist draft placement so rebuilt trees retain it after expand/collapse.
      onPendingMove: (drop) =>
        dispatch({
          type: ActionType.MovePendingItem,
          nodeId: drop.activeId,
          // At this view's root, dropped items still belong under the selected node.
          parentId: drop.parentId ?? current.selectedId,
          beforeId: drop.beforeId,
        }),
      onDelete: async (id, overId, parentId) => {
        const partitions = state.partitions ?? [];
        const pendingPartition = partitions.find(
          (partition) => partition.id === id && partition.pending,
        );

        if (pendingPartition) {
          dispatch({ type: ActionType.CancelHeaderCreate });
          return true;
        }

        const pendingNodePartition = partitions.find((partition) =>
          partition.nodes.some((node) => node.id === id && node.pending),
        );

        if (pendingNodePartition) {
          dispatch({
            type: ActionType.CancelItemCreate,
            partitionId: pendingNodePartition.id,
          });
          return true;
        }

        const location = findItemLocation(id, partitions);

        if (location.type === 'partition' && location.partitionId) {
          const partition = partitions.find(
            (item) => item.id === location.partitionId,
          );
          if (!partition) return false;

          await apis.headerApi.Delete(location.partitionId);
          dispatch({
            type: ActionType.FinalizeHeaderDelete,
            partitionId: location.partitionId,
          });
          showHeaderUndoAlert(partition);
          return true;
        }

        if (location.type === 'node' && location.partitionId) {
          const partition = partitions.find(
            (item) => item.id === location.partitionId,
          );
          if (!partition) return false;

          const token =
            current?.partitionId === location.partitionId
              ? current.token
              : (partition.tokens?.[0] ?? location.partitionId);
          if (!token) return false;

          const item = getItem(partitions, location.partitionId, id);
          if (!item) return false;

          await apis.itemApi.Delete(token, id);
          await loadHeader(location.partitionId);
          showItemUndoAlert(token, item, overId, parentId);
          return true;
        }

        return false;
      },
    }),
    [
      apis,
      current,
      loadHeader,
      navigate,
      showAlert,
      showHeaderUndoAlert,
      showItemUndoAlert,
      state.partitions,
    ],
  );

  const handleTreeDrop = useCallback(
    async (
      drop: TreeDropResult,
      contentPartitionId?: string,
      contentRootParentId: string | null = null,
    ): Promise<Succeeded> => {
      try {
        const partitions = state.partitions ?? [];
        let newParentId: string | null = null;
        let directChildrenRefresh:
          | { token: string; partitionId: string; parentId: string | null }
          | undefined;
        const activeIsPartition = partitions.some(
          (partition) => partition.id === drop.activeId,
        );

        if (contentPartitionId !== undefined) {
          if (activeIsPartition) {
            throw new Error('A partition cannot be moved within a node tree.');
          }

          const placement: TreeNodePlacementRequest = {
            destinationPartitionId: contentPartitionId,
            parentId: drop.parentId ?? contentRootParentId,
            beforeNodeId: drop.beforeId,
          };
          const destinationParentId = drop.parentId ?? contentRootParentId;
          const activeInfo = findItemLocation(drop.activeId, partitions);
          if (
            activeInfo.type === 'node' &&
            activeInfo.partitionId === contentPartitionId &&
            activeInfo.parentId === destinationParentId
          ) {
            const partition = partitions.find(
              (item) => item.id === contentPartitionId,
            );
            const token =
              current?.partitionId === contentPartitionId
                ? current.token
                : (partition?.tokens?.[0] ?? partition?.id);
            if (token) {
              directChildrenRefresh = {
                token,
                partitionId: contentPartitionId,
                parentId: destinationParentId,
              };
            }
          }

          if (destinationParentId) {
            const parentInfo = findItemLocation(
              destinationParentId,
              partitions,
            );
            if (
              activeInfo.type === 'node' &&
              activeInfo.parentId !== destinationParentId &&
              parentInfo.type === 'node'
            ) {
              newParentId = destinationParentId;
            }
          }
          await apis.treeApi.MoveNode(drop.activeId, placement);
        } else if (activeIsPartition) {
          if (drop.parentId === null) {
            const placement: TreePartitionPlacementRequest = {
              beforePartitionId: drop.beforeId,
            };
            await apis.treeApi.MovePartition(drop.activeId, placement);
          } else {
            const parentInfo = findItemLocation(drop.parentId, partitions);
            if (!parentInfo.partitionId || parentInfo.type === 'unknown') {
              throw new Error(
                'The destination tree item could not be resolved.',
              );
            }

            const placement: TreeNodePlacementRequest = {
              destinationPartitionId: parentInfo.partitionId,
              parentId: parentInfo.type === 'partition' ? null : drop.parentId,
              beforeNodeId: drop.beforeId,
            };
            if (parentInfo.type === 'node') {
              newParentId = drop.parentId;
            }

            const wrapperId = await apis.treeApi.DemotePartition(
              drop.activeId,
              placement,
            );
            dispatch({
              type: ActionType.RemapExpandedId,
              nodeId: drop.activeId,
              replacementId: wrapperId,
            });
          }
        } else {
          const activeInfo = findItemLocation(drop.activeId, partitions);
          if (activeInfo.type !== 'node' || !activeInfo.partitionId) {
            throw new Error('The dragged tree item could not be resolved.');
          }

          if (drop.parentId === null) {
            const placement: TreePartitionPlacementRequest = {
              beforePartitionId: drop.beforeId,
            };
            const partitionId = await apis.treeApi.PromoteNode(
              drop.activeId,
              placement,
            );
            dispatch({
              type: ActionType.RemapExpandedId,
              nodeId: drop.activeId,
              replacementId: partitionId,
            });
          } else {
            const parentInfo = findItemLocation(drop.parentId, partitions);
            if (!parentInfo.partitionId || parentInfo.type === 'unknown') {
              throw new Error(
                'The destination tree item could not be resolved.',
              );
            }

            const placement: TreeNodePlacementRequest = {
              destinationPartitionId: parentInfo.partitionId,
              parentId: parentInfo.type === 'partition' ? null : drop.parentId,
              beforeNodeId: drop.beforeId,
            };
            const destinationParentId =
              parentInfo.type === 'partition' ? null : drop.parentId;
            if (
              activeInfo.type === 'node' &&
              activeInfo.parentId !== drop.parentId &&
              parentInfo.type === 'node'
            ) {
              newParentId = drop.parentId;
            }

            if (
              activeInfo.type === 'node' &&
              activeInfo.partitionId === parentInfo.partitionId &&
              activeInfo.parentId === destinationParentId
            ) {
              const partition = partitions.find(
                (item) => item.id === activeInfo.partitionId,
              );
              const token =
                current?.partitionId === activeInfo.partitionId
                  ? current.token
                  : (partition?.tokens?.[0] ?? partition?.id);
              if (token) {
                directChildrenRefresh = {
                  token,
                  partitionId: activeInfo.partitionId,
                  parentId: destinationParentId,
                };
              }
            }

            await apis.treeApi.MoveNode(drop.activeId, placement);
          }
        }

        if (directChildrenRefresh) {
          const { token, partitionId, parentId } = directChildrenRefresh;
          if (!(await loadDirectChildren(token, partitionId, parentId))) {
            throw new Error(
              'The tree changed, but refreshing its siblings failed.',
            );
          }
        } else if (!(await loadHeaders())) {
          throw new Error('The tree changed, but refreshing it failed.');
        }

        if (newParentId && !state.expanded.includes(newParentId)) {
          dispatch({ type: ActionType.ToggleExpanded, nodeId: newParentId });
        }

        return true;
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'An unexpected error occurred.';
        showAlert({
          content: <div role="alert">Tree update failed: {message}</div>,
        });
        return false;
      }
    },
    [
      apis,
      createNode,
      current,
      loadDirectChildren,
      loadHeaders,
      showAlert,
      state.expanded,
      state.partitions,
    ],
  );

  const headerActions = React.useMemo<Actions>(
    (): Actions => ({
      ...sharedActions,
      onCheck: async (itemId) => {
        const location = findItemLocation(itemId, state.partitions ?? []);

        if (location.type === 'partition' && location.partitionId) {
          const partition = state.partitions?.find(
            (item) => item.id === location.partitionId,
          );
          if (!partition) return false;

          await apis.headerApi.Patch(location.partitionId, {
            complete: !partition.complete,
          });
          return loadHeader(location.partitionId);
        }

        if (location.type === 'node' && location.partitionId) {
          await apis.itemApi.Complete(location.partitionId, itemId);
          return loadHeader(location.partitionId);
        }

        return false;
      },
      custom: ({
        id,
        checklist: itemChecklist,
        partitionId,
        isPartition,
      }): CustomAction[][] => {
        if (isPartition === false && partitionId) {
          return [
            [
              {
                label: 'Checklist',
                icon: itemChecklist ? 'checked' : 'unchecked',
                fade: !itemChecklist,
                keepOpen: true,
                action: () =>
                  apis.itemApi
                    .Patch(partitionId, id, { checklist: !itemChecklist }, true)
                    .then(() => loadHeader(partitionId)),
              },
            ],
          ];
        }

        const partitionIdValue = id;
        const checklist =
          state.partitions?.find(
            (partition) => partition.id === partitionIdValue,
          )?.checklist ?? false;

        return [
          [
            {
              label: 'Checklist',
              icon: checklist ? 'checked' : 'unchecked',
              fade: !checklist,
              keepOpen: true,
              action: () =>
                apis.headerApi
                  .Patch(partitionIdValue, { checklist: !checklist })
                  .then(() => loadHeader(partitionIdValue)),
            },
          ],
          [
            {
              label: 'Delete',
              icon: 'delete',
              action: async () => {
                await apis.headerApi.Delete(partitionIdValue);

                const header = state.partitions?.find(
                  (h) => h.id == partitionIdValue,
                );

                dispatch({
                  type: ActionType.FinalizeHeaderDelete,
                  partitionId: partitionIdValue,
                });

                if (header) {
                  showHeaderUndoAlert(header);
                }

                return true;
              },
            },
          ],
        ];
      },
      onCreate: async (label, description, overId, parentId) => {
        const pendingNodePartition = state.partitions.find((partition) =>
          partition.nodes.some((node) => node.id === newNodeId && node.pending),
        );

        if (pendingNodePartition) {
          return createNode(pendingNodePartition.id, {
            label: label ?? '',
            description: description ?? '',
            overId,
            parentId,
          });
        }

        const existingPartitions = state.partitions.filter(
          (partition) => !partition.pending,
        );
        const order =
          existingPartitions.find((partition) => partition.id === overId)
            ?.order ?? existingPartitions.length;

        await apis.headerApi.CreatePartition({
          label: label ?? '',
          description: description ?? '',
          order,
        });

        return loadHeaders();
      },
      onDragEnd: (drop) => handleTreeDrop(drop),
      onUpdate: async (itemId, update) => {
        const location = findItemLocation(itemId, state.partitions ?? []);

        if (location.type === 'partition' && location.partitionId) {
          const partition = state.partitions?.find(
            (item) => item.id === location.partitionId,
          );
          if (!partition) return false;

          const put: ApiPartitionPut = {
            ...partition,
            ...update,
          };

          await apis.headerApi.Put(location.partitionId, put);
          return loadHeader(location.partitionId);
        }

        if (location.type === 'node' && location.partitionId) {
          const partition = state.partitions?.find(
            (item) => item.id === location.partitionId,
          );
          const node = partition
            ? getItem(state.partitions, location.partitionId, itemId)
            : null;
          const token = partition?.tokens?.[0] ?? partition?.id;

          if (!partition || !node || !token) return false;

          await apis.itemApi.Put(token, itemId, {
            ...node,
            ...update,
          });
          return loadHeader(location.partitionId);
        }

        return false;
      },
    }),
    [
      apis,
      authState.user,
      current,
      createNode,
      handleTreeDrop,
      loadHeader,
      loadHeaders,
      state.partitions,
      showHeaderUndoAlert,
    ],
  );

  const nodeActions = React.useMemo<Actions | null>(
    (): Actions | null =>
      !current
        ? null
        : {
            ...sharedActions,
            custom: ({ id: nodeId, checklist }) => {
              return [
                [
                  {
                    label: 'Checklist',
                    icon: checklist ? 'checked' : 'unchecked',
                    fade: !checklist,
                    keepOpen: true,
                    action: () =>
                      apis.itemApi
                        .Patch(
                          current.token!,
                          nodeId,
                          { checklist: !checklist },
                          true,
                        )
                        .then(() => loadHeader(current.token!)),
                  },
                ],
              ];
            },
            onCheck: async (nodeId) => {
              const item = getItem(
                state.partitions,
                current.partitionId!,
                nodeId,
              );
              if (!item) return false;

              await apis.itemApi.Complete(current.token!, nodeId);
              return loadDirectChildren(
                current.token!,
                current.partitionId!,
                item.parentId,
              );
            },
            onCreate: (label, description, overId, parentId) =>
              createNode(current.partitionId!, {
                label,
                description,
                overId,
                parentId: parentId ?? current.selectedId,
              }),
            onDragEnd: (drop) =>
              handleTreeDrop(drop, current.partitionId!, current.selectedId),
            onUpdate: async (activeId, update) => {
              console.log('ITEM UPDATE', activeId, update);
              if (current.partitionId) {
                const item = getItem(
                  state.partitions,
                  current.partitionId,
                  activeId,
                );

                if (item && current.token) {
                  await apis.itemApi.Put(current.token, activeId, {
                    ...item,
                    ...update,
                  });

                  return await loadItem(current.token, activeId);
                }
              }

              return Promise.resolve(false);
            },
          },
    [
      apis,
      current,
      handleTreeDrop,
      loadDirectChildren,
      loadHeader,
      state.partitions,
    ],
  );

  const mainRef = React.useRef<HTMLDivElement>(null);

  return (
    <Router>
      <Navbar
        authState={authState}
        syncing={state.syncing}
        theme={themeState.current}
        onSetTheme={themeState.setTheme}
      />
      <main ref={mainRef}>
        <SlideTransition
          current={current}
          render={(vm) => (
            <Container className={cn(styles.ViewContainer)}>
              {!vm.token && (
                <>
                  <Form.Control
                    className={styles.SearchInput}
                    type="search"
                    aria-label="Search lists and items"
                    placeholder="Search lists and items"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                  />
                  {searchQuery.trim() && (
                    <SearchResults
                      results={searchResults}
                      query={searchQuery}
                      navigate={navigate}
                      loading={state.loading}
                      syncing={state.syncing}
                    />
                  )}
                </>
              )}
              {vm.path && <Breadcrumbs path={vm.path} navigate={navigate} />}
              {vm.featured && (
                <ItemFeature
                  node={vm.featured}
                  hooks={
                    vm.selectedId ? (nodeActions ?? undefined) : headerActions
                  }
                  onUp={() => {
                    if (!vm.partitionId) return;
                    if (!vm.selectedId) {
                      navigate();
                      return;
                    }

                    const selectedNode = getItem(
                      state.partitions,
                      vm.partitionId,
                      vm.selectedId,
                    );

                    navigate(
                      vm.token ?? undefined,
                      selectedNode?.parentId ?? undefined,
                    );
                  }}
                  onShare={() => setQueryParams({ share: 'true' })}
                />
              )}

              {Boolean(vm.items) ? (
                searchQuery.trim() && !vm.token ? null : (
                  <SortableTree
                    {...vm.treeProps}
                    defaultItems={vm.items}
                    actions={
                      // TODO: typescript
                      vm.depth === 0
                        ? headerActions
                        : (nodeActions ?? undefined)
                    }
                  />
                )
              ) : Boolean(state.loading || state.syncing) ? (
                <Spinner animation="border" />
              ) : (
                <div className={cn(styles.NotFound)}>
                  <div>
                    {Boolean(vm.token)
                      ? 'List not found'
                      : 'No lists available'}
                  </div>
                  <a className="small" href="/">
                    Go home
                  </a>
                </div>
              )}
            </Container>
          )}
        />
      </main>

      <FloatingUi
        partitionId={current.partitionId}
        selectedId={current.selectedId}
        readonly={current.readonly ?? false}
        items={current.items}
        containerRef={mainRef}
        dispatch={dispatch}
        showAlert={showAlert}
      />

      {AlertList}

      <ShareModal
        show={navState.queryParams.share === 'true'}
        shareLinks={current.featured?.shareLinks}
        onClose={() => setQueryParams({ share: null })}
        onDelete={(id: string) =>
          apis.shareApi.Delete(id).then(() => loadHeader(current.partitionId!))
        }
        onShare={(share) =>
          apis.shareApi
            .Share(current.partitionId!, share)
            .then(() => loadHeader(current.partitionId!))
        }
        onUpdate={(id: string, put: MinimumLink) =>
          apis.shareApi
            .Put(id, { token: put.token ?? '', ...put })
            .then(() => loadHeader(current.partitionId!))
        }
      />
    </Router>
  );

  function showHeaderUndoAlert(header: Partition) {
    const alertId = showAlert({
      content: (
        <>
          <strong>"{header.label}"</strong> was deleted.{' '}
          <Alert.Link
            onClick={() =>
              apis.headerApi
                .Restore(header.id, { order: header.order })
                .then(() => {
                  // TODO: loading items could be skipped
                  loadHeaders(/* skipItems = true */);
                  hideAlert(alertId);
                })
            }
          >
            Undo
          </Alert.Link>
        </>
      ),
    });
  }

  function showItemUndoAlert(
    token: string,
    item: Node,
    overId: string | null,
    parentId: string | null,
  ) {
    const alertId = showAlert({
      content: (
        <>
          <strong>"{item.label}"</strong> was deleted.{' '}
          <Alert.Link
            onClick={() =>
              apis.itemApi
                .Restore(token, item.id, overId, parentId)
                .then(() => {
                  loadHeader(item.partitionId);
                  hideAlert(alertId);
                })
            }
          >
            Undo
          </Alert.Link>
        </>
      ),
    });
  }
};

function getItem(
  headers: Partition[],
  partitionId: string,
  itemId: string,
): Node | null {
  const header = headers?.find((h) => h.id == partitionId);

  return header?.nodes?.find((i) => i.id == itemId) ?? null;
}

// Helper to find item details
const findItemLocation = (
  itemId: string,
  partitions: Partition[],
): {
  type: string;
  partitionId?: string;
  parentId?: string;
  label?: string;
  order?: number;
} => {
  // Check if it's a top-level partition
  const partition = partitions.find((p) => p.id === itemId);
  if (partition) {
    return {
      type: 'partition',
      partitionId: partition.id,
      label: partition.label,
      order: partition.order,
    };
  }

  // Check if it's a node nested in a partition
  for (const p of partitions) {
    const node = p.nodes?.find((n) => n.id === itemId);
    if (node) {
      return {
        type: 'node',
        partitionId: p.id,
        parentId: node.parentId ?? undefined,
        label: node.label,
        order: node.index,
      };
    }
  }

  return { type: 'unknown' };
};
