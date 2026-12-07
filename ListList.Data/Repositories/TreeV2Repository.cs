using ListList.Data.Models;
using ListList.Data.Models.Entities;
using ListList.Data.Repositories.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace ListList.Data.Repositories;

public class TreeV2Repository(ListListContext context) : ITreeV2Repository
{
    private readonly ListListContext _context = context;

    public async Task MoveNode(Guid ownerId, Guid nodeId, Guid destinationPartitionId, Guid? parentId, Guid? beforeNodeId)
    {
        await using var transaction = await _context.Database.BeginTransactionAsync();
        var source = await GetNodeAndPartition(ownerId, nodeId);
        var destination = await GetPartition(ownerId, destinationPartitionId);
        var sourceNodes = await GetActiveNodes(source.Partition.Id);
        var destinationNodes = source.Partition.Id == destination.Id
            ? sourceNodes
            : await GetActiveNodes(destination.Id);
        var sourceRoots = BuildForest(sourceNodes);
        var destinationRoots = source.Partition.Id == destination.Id
            ? sourceRoots
            : BuildForest(destinationNodes);
        var moving = FindNode(sourceRoots, nodeId)
            ?? throw new InvalidOperationException("The node hierarchy is invalid.");

        if (beforeNodeId == nodeId)
        {
            if (source.Partition.Id != destination.Id ||
                parentId != moving.Parent?.Entity.Id)
            {
                throw new InvalidOperationException("A node can only be placed before itself in its current sibling list.");
            }

            await transaction.CommitAsync();
            return;
        }

        var parent = FindDestinationParent(destinationRoots, parentId);
        if (parent is not null && IsWithin(moving, parent))
        {
            throw new InvalidOperationException("A node cannot become a child of itself or its descendants.");
        }

        var siblings = parent?.Children ?? destinationRoots;
        var before = FindBeforeSibling(destinationRoots, siblings, parentId, beforeNodeId);
        var sourceSiblings = moving.Parent?.Children ?? sourceRoots;
        var currentIndex = sourceSiblings.IndexOf(moving);
        var currentNextId = currentIndex + 1 < sourceSiblings.Count
            ? sourceSiblings[currentIndex + 1].Entity.Id
            : (Guid?)null;

        if (source.Partition.Id == destination.Id &&
            ReferenceEquals(moving.Parent, parent) &&
            currentNextId == beforeNodeId)
        {
            await transaction.CommitAsync();
            return;
        }

        sourceSiblings.Remove(moving);
        var insertionIndex = before is null ? siblings.Count : siblings.IndexOf(before);
        siblings.Insert(insertionIndex, moving);
        moving.Parent = parent;
        if (source.Partition.Id != destination.Id)
        {
            SetPartition(moving, destination.Id, destination.Checklist);
        }

        if (source.Partition.Id != destination.Id)
        {
            Reindex(sourceRoots);
        }

        Reindex(destinationRoots);
        await _context.SaveChangesAsync();
        await transaction.CommitAsync();
    }

    public async Task<Guid> CopyNode(Guid ownerId, Guid nodeId, Guid destinationPartitionId, Guid? parentId, Guid? beforeNodeId)
    {
        await using var transaction = await _context.Database.BeginTransactionAsync();
        var source = await GetNodeAndPartition(ownerId, nodeId);
        var destination = await GetPartition(ownerId, destinationPartitionId);
        var sourceNodes = await GetActiveNodes(source.Partition.Id);
        var destinationNodes = source.Partition.Id == destination.Id
            ? sourceNodes
            : await GetActiveNodes(destination.Id);
        var sourceRoots = BuildForest(sourceNodes);
        var destinationRoots = source.Partition.Id == destination.Id
            ? sourceRoots
            : BuildForest(destinationNodes);
        var original = FindNode(sourceRoots, nodeId)
            ?? throw new InvalidOperationException("The node hierarchy is invalid.");
        var parent = FindDestinationParent(destinationRoots, parentId);
        var siblings = parent?.Children ?? destinationRoots;
        var before = FindBeforeSibling(destinationRoots, siblings, parentId, beforeNodeId);
        var copy = CloneBranch(original, destination.Id, null);
        var insertionIndex = before is null ? siblings.Count : siblings.IndexOf(before);
        siblings.Insert(insertionIndex, copy);
        copy.Parent = parent;

        Reindex(destinationRoots);
        _context.Nodes.AddRange(Flatten(copy).Select(branch => branch.Entity));
        await _context.SaveChangesAsync();
        await transaction.CommitAsync();
        return copy.Entity.Id;
    }

    public async Task<Guid> PromoteNode(Guid ownerId, Guid nodeId, Guid? beforePartitionId)
    {
        await using var transaction = await _context.Database.BeginTransactionAsync();
        var source = await GetNodeAndPartition(ownerId, nodeId);
        var partitions = await GetActivePartitions(ownerId);
        var partitionIndex = FindPartitionInsertionIndex(partitions, beforePartitionId);
        var roots = BuildForest(await GetActiveNodes(source.Partition.Id));
        var promoted = FindNode(roots, nodeId)
            ?? throw new InvalidOperationException("The node hierarchy is invalid.");
        var sourceSiblings = promoted.Parent?.Children ?? roots;
        sourceSiblings.Remove(promoted);
        var descendants = promoted.Children;
        foreach (var descendant in descendants)
        {
            descendant.Parent = null;
        }

        var partition = new PartitionEntity
        {
            Id = Guid.NewGuid(),
            OwnerId = ownerId,
            Label = promoted.Entity.Label ?? string.Empty,
            Description = promoted.Entity.Description ?? string.Empty,
            Checklist = source.Partition.Checklist,
            Complete = promoted.Entity.Complete,
        };

        foreach (var descendant in descendants)
        {
            SetPartition(descendant, partition.Id, partition.Checklist);
        }

        Reindex(roots);
        Reindex(descendants);
        _context.Nodes.Remove(promoted.Entity);
        partitions.Insert(partitionIndex, partition);
        ReindexPartitions(partitions);
        _context.Partitions.Add(partition);

        await _context.SaveChangesAsync();
        await transaction.CommitAsync();
        return partition.Id;
    }

    public async Task MovePartition(Guid ownerId, Guid partitionId, Guid? beforePartitionId)
    {
        await using var transaction = await _context.Database.BeginTransactionAsync();
        var partitions = await GetActivePartitions(ownerId);
        var source = partitions.SingleOrDefault(partition => partition.Id == partitionId)
            ?? throw new KeyNotFoundException("The partition was not found.");

        if (beforePartitionId == partitionId)
        {
            await transaction.CommitAsync();
            return;
        }

        var insertionIndex = FindPartitionInsertionIndex(partitions, beforePartitionId);
        var currentIndex = partitions.IndexOf(source);
        var currentNextId = currentIndex + 1 < partitions.Count ? partitions[currentIndex + 1].Id : (Guid?)null;
        if (currentNextId == beforePartitionId)
        {
            await transaction.CommitAsync();
            return;
        }

        partitions.Remove(source);
        if (beforePartitionId is not null)
        {
            insertionIndex = partitions.FindIndex(partition => partition.Id == beforePartitionId);
        }
        else
        {
            insertionIndex = partitions.Count;
        }

        partitions.Insert(insertionIndex, source);
        ReindexPartitions(partitions);
        await _context.SaveChangesAsync();
        await transaction.CommitAsync();
    }

    public async Task<Guid> CopyPartition(Guid ownerId, Guid partitionId, Guid? beforePartitionId)
    {
        await using var transaction = await _context.Database.BeginTransactionAsync();
        var partitions = await GetActivePartitions(ownerId);
        var source = partitions.SingleOrDefault(partition => partition.Id == partitionId)
            ?? throw new KeyNotFoundException("The partition was not found.");
        var insertionIndex = FindPartitionInsertionIndex(partitions, beforePartitionId);
        var sourceRoots = BuildForest(await GetActiveNodes(source.Id));
        var copy = new PartitionEntity
        {
            Id = Guid.NewGuid(),
            OwnerId = ownerId,
            Label = source.Label,
            Description = source.Description,
            Checklist = source.Checklist,
            Complete = source.Complete,
        };
        var copiedRoots = sourceRoots.Select(root => CloneBranch(root, copy.Id, null)).ToList();
        Reindex(copiedRoots);
        partitions.Insert(insertionIndex, copy);
        ReindexPartitions(partitions);
        _context.Partitions.Add(copy);
        _context.Nodes.AddRange(copiedRoots.SelectMany(Flatten).Select(branch => branch.Entity));

        await _context.SaveChangesAsync();
        await transaction.CommitAsync();
        return copy.Id;
    }

    public async Task<Guid> DemotePartition(Guid ownerId, Guid partitionId, Guid destinationPartitionId, Guid? parentId, Guid? beforeNodeId)
    {
        await using var transaction = await _context.Database.BeginTransactionAsync();
        var source = await GetPartition(ownerId, partitionId);
        var destination = await GetPartition(ownerId, destinationPartitionId);
        if (source.Id == destination.Id)
        {
            throw new InvalidOperationException("A partition cannot be demoted into itself.");
        }

        var partitions = await GetActivePartitions(ownerId);
        var sourceRoots = BuildForest(await GetActiveNodes(source.Id));
        var destinationRoots = BuildForest(await GetActiveNodes(destination.Id));
        var parent = FindDestinationParent(destinationRoots, parentId);
        var siblings = parent?.Children ?? destinationRoots;
        var before = FindBeforeSibling(destinationRoots, siblings, parentId, beforeNodeId);
        var wrapper = new NodeBranch(new NodeEntity
        {
            Id = Guid.NewGuid(),
            PartitionId = destination.Id,
            Label = source.Label,
            Description = source.Description,
            Checklist = destination.Checklist,
        })
        {
            Parent = parent,
            Children = sourceRoots,
        };
        foreach (var root in sourceRoots)
        {
            root.Parent = wrapper;
            SetPartition(root, destination.Id, destination.Checklist);
        }

        var insertionIndex = before is null ? siblings.Count : siblings.IndexOf(before);
        siblings.Insert(insertionIndex, wrapper);
        Reindex(destinationRoots);

        partitions.Remove(source);
        ReindexPartitions(partitions);
        _context.Partitions.Remove(source);
        _context.Nodes.Add(wrapper.Entity);
        await _context.SaveChangesAsync();
        await transaction.CommitAsync();
        return wrapper.Entity.Id;
    }

    private async Task<(PartitionEntity Partition, NodeEntity Node)> GetNodeAndPartition(Guid ownerId, Guid nodeId)
    {
        var node = await _context.Nodes.SingleOrDefaultAsync(item => item.Id == nodeId && !item.Deleted);
        if (node is null)
        {
            throw new KeyNotFoundException("The node was not found.");
        }

        var partition = await GetPartition(ownerId, node.PartitionId);
        return (partition, node);
    }

    private async Task<PartitionEntity> GetPartition(Guid ownerId, Guid partitionId)
        => await _context.Partitions.SingleOrDefaultAsync(partition =>
               partition.Id == partitionId && partition.OwnerId == ownerId && !partition.Deleted)
           ?? throw new KeyNotFoundException("The partition was not found.");

    private async Task<List<NodeEntity>> GetActiveNodes(Guid partitionId)
        => await _context.Nodes
            .Where(node => node.PartitionId == partitionId && !node.Deleted)
            .OrderBy(node => node.Left)
            .ToListAsync();

    private async Task<List<PartitionEntity>> GetActivePartitions(Guid ownerId)
        => await _context.Partitions
            .Where(partition => partition.OwnerId == ownerId && !partition.Deleted)
            .OrderBy(partition => partition.Order)
            .ToListAsync();

    private int FindPartitionInsertionIndex(List<PartitionEntity> partitions, Guid? beforePartitionId)
    {
        if (beforePartitionId is null)
        {
            return partitions.Count;
        }

        var index = partitions.FindIndex(partition => partition.Id == beforePartitionId);
        return index >= 0
            ? index
            : throw new KeyNotFoundException("The destination partition was not found.");
    }

    private static NodeBranch? FindDestinationParent(List<NodeBranch> roots, Guid? parentId)
    {
        if (parentId is null)
        {
            return null;
        }

        return FindNode(roots, parentId.Value)
            ?? throw new KeyNotFoundException("The destination parent was not found.");
    }

    private static NodeBranch? FindBeforeSibling(
        List<NodeBranch> roots,
        List<NodeBranch> siblings,
        Guid? parentId,
        Guid? beforeNodeId)
    {
        if (beforeNodeId is null)
        {
            return null;
        }

        var before = FindNode(roots, beforeNodeId.Value)
            ?? throw new KeyNotFoundException("The destination node was not found.");
        if (!ReferenceEquals(before.Parent, parentId is null ? null : FindNode(roots, parentId.Value)) ||
            !siblings.Contains(before))
        {
            throw new InvalidOperationException("The destination node is not a child of the specified parent.");
        }

        return before;
    }

    private static List<NodeBranch> BuildForest(List<NodeEntity> nodes)
    {
        var roots = new List<NodeBranch>();
        var stack = new Stack<NodeBranch>();
        foreach (var node in nodes.OrderBy(item => item.Left))
        {
            if (node.Left < 1 || node.Right <= node.Left)
            {
                throw new InvalidOperationException("The node hierarchy contains invalid nested-set coordinates.");
            }

            while (stack.TryPeek(out var ancestor) && ancestor.Entity.Right < node.Left)
            {
                stack.Pop();
            }

            var branch = new NodeBranch(node);
            if (stack.TryPeek(out var parent))
            {
                if (node.Right >= parent.Entity.Right)
                {
                    throw new InvalidOperationException("The node hierarchy contains overlapping nested-set coordinates.");
                }

                branch.Parent = parent;
                parent.Children.Add(branch);
            }
            else
            {
                roots.Add(branch);
            }

            stack.Push(branch);
        }

        return roots;
    }

    private static NodeBranch? FindNode(IEnumerable<NodeBranch> branches, Guid id)
    {
        foreach (var branch in branches)
        {
            if (branch.Entity.Id == id)
            {
                return branch;
            }

            var descendant = FindNode(branch.Children, id);
            if (descendant is not null)
            {
                return descendant;
            }
        }

        return null;
    }

    private static bool IsWithin(NodeBranch ancestor, NodeBranch candidate)
        => ReferenceEquals(ancestor, candidate) || ancestor.Children.Any(child => IsWithin(child, candidate));

    private static NodeBranch CloneBranch(NodeBranch source, Guid partitionId, NodeBranch? parent)
    {
        var clone = new NodeBranch(new NodeEntity
        {
            Id = Guid.NewGuid(),
            PartitionId = partitionId,
            Label = source.Entity.Label,
            Description = source.Entity.Description,
            Complete = source.Entity.Complete,
            Checklist = source.Entity.Checklist,
            CompletedOn = source.Entity.CompletedOn,
        })
        {
            Parent = parent,
        };
        clone.Children = source.Children
            .Select(child => CloneBranch(child, partitionId, clone))
            .ToList();
        return clone;
    }

    private static IEnumerable<NodeBranch> Flatten(NodeBranch branch)
    {
        yield return branch;
        foreach (var child in branch.Children)
        {
            foreach (var descendant in Flatten(child))
            {
                yield return descendant;
            }
        }
    }

    private static IEnumerable<NodeBranch> Flatten(IEnumerable<NodeBranch> branches)
        => branches.SelectMany(Flatten);

    private static void SetPartition(NodeBranch branch, Guid partitionId, bool checklist)
    {
        branch.Entity.PartitionId = partitionId;
        branch.Entity.Checklist = checklist;
        foreach (var child in branch.Children)
        {
            SetPartition(child, partitionId, checklist);
        }
    }

    private static void Reindex(List<NodeBranch> roots)
    {
        var index = 1;
        foreach (var root in roots)
        {
            Reindex(root, ref index);
        }
    }

    private static void Reindex(NodeBranch branch, ref int index)
    {
        branch.Entity.Left = index++;
        foreach (var child in branch.Children)
        {
            Reindex(child, ref index);
        }

        branch.Entity.Right = index++;
    }

    private static void ReindexPartitions(List<PartitionEntity> partitions)
    {
        for (var index = 0; index < partitions.Count; index++)
        {
            partitions[index].Order = index;
        }
    }

    private sealed class NodeBranch(NodeEntity entity)
    {
        public NodeEntity Entity { get; } = entity;
        public NodeBranch? Parent { get; set; }
        public List<NodeBranch> Children { get; set; } = [];
    }
}
