namespace ListList.Data.Repositories.Interfaces;

public interface ITreeV2Repository
{
    Task MoveNode(Guid ownerId, Guid nodeId, Guid destinationPartitionId, Guid? parentId, Guid? beforeNodeId);
    Task<Guid> CopyNode(Guid ownerId, Guid nodeId, Guid destinationPartitionId, Guid? parentId, Guid? beforeNodeId);
    Task<Guid> PromoteNode(Guid ownerId, Guid nodeId, Guid? beforePartitionId);
    Task MovePartition(Guid ownerId, Guid partitionId, Guid? beforePartitionId);
    Task<Guid> CopyPartition(Guid ownerId, Guid partitionId, Guid? beforePartitionId);
    Task<Guid> DemotePartition(Guid ownerId, Guid partitionId, Guid destinationPartitionId, Guid? parentId, Guid? beforeNodeId);
}
