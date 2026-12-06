import { Api } from '.';
import { Guid } from '../contracts';

export interface TreeNodePlacementRequest {
  destinationPartitionId: Guid;
  parentId: Guid | null;
  beforeNodeId: Guid | null;
}

export interface TreePartitionPlacementRequest {
  beforePartitionId: Guid | null;
}

export class TreeApi extends Api {
  constructor() {
    super('tree/v2');
  }

  public MoveNode = (
    nodeId: Guid,
    placement: TreeNodePlacementRequest,
  ): Promise<void> => {
    this.setActionPath(`nodes/${nodeId}/move`);

    return this.executePost(placement, null, false);
  };

  public CopyNode = (
    nodeId: Guid,
    placement: TreeNodePlacementRequest,
  ): Promise<Guid> => {
    this.setActionPath(`nodes/${nodeId}/copy`);

    return this.executePost(placement, null, true);
  };

  public PromoteNode = (
    nodeId: Guid,
    placement: TreePartitionPlacementRequest,
  ): Promise<Guid> => {
    this.setActionPath(`nodes/${nodeId}/promote`);

    return this.executePost(placement, null, true);
  };

  public MovePartition = (
    partitionId: Guid,
    placement: TreePartitionPlacementRequest,
  ): Promise<void> => {
    this.setActionPath(`partitions/${partitionId}/move`);

    return this.executePost(placement, null, false);
  };

  public CopyPartition = (
    partitionId: Guid,
    placement: TreePartitionPlacementRequest,
  ): Promise<Guid> => {
    this.setActionPath(`partitions/${partitionId}/copy`);

    return this.executePost(placement, null, true);
  };

  public DemotePartition = (
    partitionId: Guid,
    placement: TreeNodePlacementRequest,
  ): Promise<Guid> => {
    this.setActionPath(`partitions/${partitionId}/demote`);

    return this.executePost(placement, null, true);
  };
}
