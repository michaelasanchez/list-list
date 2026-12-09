import { Api } from '.';
import { ApiNode, ApiNodePatch, ApiNodePut, Guid } from '../contracts';

export class NodeApi extends Api {
  constructor() {
    super('');
  }

  public Complete = (token: string, nodeId: Guid): Promise<void> => {
    this.setActionPath(`${token}/node/${nodeId}/complete`);

    return this.executePost(null, null, false);
  };

  public Delete = (token: string, nodeId: string): Promise<void> => {
    return this.executeDelete(`${token}/node/${nodeId}`);
  };

  public GetById = (token: string, nodeId: string): Promise<ApiNode> => {
    this.setActionPath(`${token}/node/${nodeId}`);

    return this.executeGet();
  };

  public GetDirectChildren = (
    token: string,
    partitionId: Guid,
    nodeId: Guid | null,
  ): Promise<ApiNode[]> => {
    this.setActionPath(`${token}/node`);

    return this.executeGet({
      partitionId,
      ...(nodeId ? { nodeId } : {}),
    });
  };

  public Patch = (
    token: string,
    nodeId: string,
    patch: ApiNodePatch,
    recursive?: boolean,
  ): Promise<void> => {
    const actionPath = `${token}/node/${nodeId}`;

    if (recursive) {
      this.setQueryParameters({ recursive });
    }

    return this.executePatch(actionPath, patch);
  };

  public Put = (
    token: string,
    nodeId: string,
    put: ApiNodePut,
  ): Promise<void> => {
    this.setActionPath(`${token}/node/${nodeId}`);

    return this.executePut(put);
  };

  public Restore = (
    token: string,
    nodeId: string,
    overId?: string | null,
    parentId?: string | null,
  ): Promise<void> => {
    this.setActionPath(`${token}/node/${nodeId}/restore`);

    return this.executePost({ overId, parentId }, null, false);
  };
}
