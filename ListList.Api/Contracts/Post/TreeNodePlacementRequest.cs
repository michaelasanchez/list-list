namespace ListList.Api.Contracts.Post;

public sealed record TreeNodePlacementRequest(
    Guid DestinationPartitionId,
    Guid? ParentId,
    Guid? BeforeNodeId);
