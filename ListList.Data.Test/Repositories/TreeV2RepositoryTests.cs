using FluentAssertions;
using ListList.Data.Models;
using ListList.Data.Models.Entities;
using ListList.Data.Repositories;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace ListList.Data.Test.Repositories;

public class TreeV2RepositoryTests : IDisposable
{
    private readonly SqliteConnection _connection = new("Data Source=:memory:");
    private readonly ListListContext _context;
    private readonly TreeV2Repository _repository;
    private readonly Guid _ownerId = Guid.NewGuid();

    public TreeV2RepositoryTests()
    {
        _connection.Open();
        var options = new DbContextOptionsBuilder<ListListContext>()
            .UseSqlite(_connection)
            .Options;
        _context = new ListListContext(options);
        _context.Database.EnsureCreated();
        _context.Users.Add(new UserEntity
        {
            Id = _ownerId,
            Subject = Guid.NewGuid().ToString(),
            Email = "tree-tests@example.test",
            Name = "Tree Tests",
        });
        _context.SaveChanges();
        _repository = new TreeV2Repository(_context);
    }

    [Fact]
    public async Task MoveNode_MovesSubtreeToRequestedSiblingPosition()
    {
        var source = await SeedPartition("Source");
        var destination = await SeedPartition("Destination");
        var moving = await SeedNode(source.Id, 1, 4, "moving", complete: true);
        var descendant = await SeedNode(source.Id, 2, 3, "descendant", complete: true);
        var remaining = await SeedNode(source.Id, 5, 6, "remaining");
        var destinationNode = await SeedNode(destination.Id, 1, 2, "destination");

        await _repository.MoveNode(_ownerId, moving.Id, destination.Id, null, destinationNode.Id);

        var nodes = await _context.Nodes.Where(node => !node.Deleted).ToListAsync();
        nodes.Should().Contain(node => node.Id == moving.Id && node.PartitionId == destination.Id && node.Left == 1 && node.Right == 4 && node.Complete);
        nodes.Should().Contain(node => node.Id == descendant.Id && node.PartitionId == destination.Id && node.Left == 2 && node.Right == 3 && node.Complete);
        nodes.Should().Contain(node => node.Id == destinationNode.Id && node.Left == 5 && node.Right == 6);
        nodes.Should().Contain(node => node.Id == remaining.Id && node.PartitionId == source.Id && node.Left == 1 && node.Right == 2);
    }

    [Fact]
    public async Task MoveNode_ReordersSiblingBeforeAnchorAndReindexesTree()
    {
        var partition = await SeedPartition("Partition");
        var first = await SeedNode(partition.Id, 1, 2, "first");
        var second = await SeedNode(partition.Id, 3, 4, "second");
        var third = await SeedNode(partition.Id, 5, 6, "third");

        await _repository.MoveNode(_ownerId, third.Id, partition.Id, null, first.Id);

        var nodes = await _context.Nodes.OrderBy(node => node.Left).ToListAsync();
        nodes.Select(node => node.Id).Should().Equal(third.Id, first.Id, second.Id);
        nodes.Select(node => (node.Left, node.Right)).Should().Equal(
            (1, 2),
            (3, 4),
            (5, 6));
    }

    [Fact]
    public async Task MoveNode_KeepingCurrentSiblingPositionIsNoOp()
    {
        var partition = await SeedPartition("Partition");
        var first = await SeedNode(partition.Id, 1, 2, "first");
        var second = await SeedNode(partition.Id, 3, 4, "second");

        await _repository.MoveNode(_ownerId, first.Id, partition.Id, null, second.Id);

        var nodes = await _context.Nodes.OrderBy(node => node.Left).ToListAsync();
        nodes.Select(node => node.Id).Should().Equal(first.Id, second.Id);
        nodes.Select(node => (node.Left, node.Right)).Should().Equal((1, 2), (3, 4));
    }

    [Fact]
    public async Task MoveNode_AppendsToEmptyPartitionRoot()
    {
        var source = await SeedPartition("Source");
        var destination = await SeedPartition("Destination");
        var root = await SeedNode(source.Id, 1, 4, "root");
        var child = await SeedNode(source.Id, 2, 3, "child");

        await _repository.MoveNode(_ownerId, root.Id, destination.Id, null, null);

        var movedNodes = await _context.Nodes
            .Where(node => node.PartitionId == destination.Id)
            .OrderBy(node => node.Left)
            .ToListAsync();
        movedNodes.Select(node => node.Id).Should().Equal(root.Id, child.Id);
        movedNodes.Select(node => (node.Left, node.Right)).Should().Equal((1, 4), (2, 3));
    }

    [Fact]
    public async Task MoveNode_RejectsAnchorFromDifferentSiblingListWithoutChangingData()
    {
        var partition = await SeedPartition("Partition");
        var root = await SeedNode(partition.Id, 1, 4, "root");
        var child = await SeedNode(partition.Id, 2, 3, "child");
        var otherRoot = await SeedNode(partition.Id, 5, 6, "other-root");

        var act = () => _repository.MoveNode(_ownerId, otherRoot.Id, partition.Id, null, child.Id);

        await act.Should().ThrowAsync<InvalidOperationException>();
        var nodes = await _context.Nodes.OrderBy(node => node.Left).ToListAsync();
        nodes.Select(node => (node.Id, node.Left, node.Right)).Should().Equal(
            (root.Id, 1, 4),
            (child.Id, 2, 3),
            (otherRoot.Id, 5, 6));
    }

    [Fact]
    public async Task CopyNode_CreatesIndependentSubtreeAndReturnsNewRootId()
    {
        var source = await SeedPartition("Source");
        var destination = await SeedPartition("Destination");
        var root = await SeedNode(source.Id, 1, 4, "root", complete: true);
        await SeedNode(source.Id, 2, 3, "child", complete: true);

        var copiedRootId = await _repository.CopyNode(_ownerId, root.Id, destination.Id, null, null);

        var copiedNodes = await _context.Nodes
            .Where(node => node.PartitionId == destination.Id)
            .OrderBy(node => node.Left)
            .ToListAsync();
        copiedNodes.Should().HaveCount(2);
        copiedNodes[0].Id.Should().Be(copiedRootId).And.NotBe(root.Id);
        copiedNodes.Should().OnlyContain(node => node.Complete);
        copiedNodes[0].Left.Should().Be(1);
        copiedNodes[0].Right.Should().Be(4);
        copiedNodes[1].Left.Should().Be(2);
        copiedNodes[1].Right.Should().Be(3);
        (await _context.Nodes.CountAsync(node => node.PartitionId == source.Id)).Should().Be(2);
    }

    [Fact]
    public async Task PromoteNode_CreatesPartitionAndMovesDescendantsPreservingChecklist()
    {
        var source = await SeedPartition("Source", checklist: true, order: 0);
        var following = await SeedPartition("Following", order: 1);
        var promoted = await SeedNode(source.Id, 1, 4, "promoted", complete: true);
        var descendant = await SeedNode(source.Id, 2, 3, "descendant", complete: true);
        var remaining = await SeedNode(source.Id, 5, 6, "remaining");

        var partitionId = await _repository.PromoteNode(_ownerId, promoted.Id, following.Id);

        var partition = await _context.Partitions.SingleAsync(item => item.Id == partitionId);
        partition.Label.Should().Be("promoted");
        partition.Checklist.Should().BeTrue();
        partition.Order.Should().Be(1);
        (await _context.Partitions.SingleAsync(item => item.Id == following.Id)).Order.Should().Be(2);
        (await _context.Nodes.AnyAsync(item => item.Id == promoted.Id)).Should().BeFalse();
        var promotedDescendant = await _context.Nodes.SingleAsync(item => item.Id == descendant.Id);
        promotedDescendant.PartitionId.Should().Be(partitionId);
        promotedDescendant.Left.Should().Be(1);
        promotedDescendant.Right.Should().Be(2);
        promotedDescendant.Complete.Should().BeTrue();
        var remainingNode = await _context.Nodes.SingleAsync(item => item.Id == remaining.Id);
        remainingNode.Left.Should().Be(1);
        remainingNode.Right.Should().Be(2);
    }

    [Fact]
    public async Task MovePartition_ReordersBeforeAnchorAndKeepsOrdersContiguous()
    {
        var first = await SeedPartition("First", order: 0);
        var second = await SeedPartition("Second", order: 1);
        var third = await SeedPartition("Third", order: 2);

        await _repository.MovePartition(_ownerId, third.Id, first.Id);

        var partitions = await _context.Partitions.OrderBy(item => item.Order).ToListAsync();
        partitions.Select(item => item.Id).Should().Equal(third.Id, first.Id, second.Id);
        partitions.Select(item => item.Order).Should().Equal(0, 1, 2);
    }

    [Fact]
    public async Task MovePartition_KeepingCurrentPositionIsNoOp()
    {
        var first = await SeedPartition("First", order: 0);
        var second = await SeedPartition("Second", order: 1);
        var third = await SeedPartition("Third", order: 2);

        await _repository.MovePartition(_ownerId, first.Id, second.Id);

        var partitions = await _context.Partitions.OrderBy(item => item.Order).ToListAsync();
        partitions.Select(item => item.Id).Should().Equal(first.Id, second.Id, third.Id);
        partitions.Select(item => item.Order).Should().Equal(0, 1, 2);
    }

    [Fact]
    public async Task CopyPartition_ClonesMetadataAndActiveNodesWithNewIds()
    {
        var source = await SeedPartition("Source", checklist: true, order: 0);
        var following = await SeedPartition("Following", order: 1);
        var sourceRoot = await SeedNode(source.Id, 1, 4, "root", complete: true);
        await SeedNode(source.Id, 2, 3, "child", complete: true);
        await SeedNode(source.Id, 5, 6, "deleted", deleted: true);
        _context.ShareLinks.Add(new ShareLinkEntity
        {
            Id = Guid.NewGuid(),
            PartitionId = source.Id,
            Token = Guid.NewGuid().ToString("N"),
        });
        await _context.SaveChangesAsync();

        var copyId = await _repository.CopyPartition(_ownerId, source.Id, following.Id);

        var copy = await _context.Partitions.SingleAsync(item => item.Id == copyId);
        copy.Label.Should().Be(source.Label);
        copy.Description.Should().Be(source.Description);
        copy.Checklist.Should().BeTrue();
        copy.Order.Should().Be(1);
        (await _context.Partitions.SingleAsync(item => item.Id == following.Id)).Order.Should().Be(2);
        var copiedNodes = await _context.Nodes.Where(node => node.PartitionId == copyId).OrderBy(node => node.Left).ToListAsync();
        copiedNodes.Should().HaveCount(2);
        copiedNodes.Select(node => node.Id).Should().NotContain(sourceRoot.Id);
        copiedNodes.Select(node => node.Label).Should().Equal("root", "child");
        copiedNodes.Should().OnlyContain(node => node.Complete);
        (await _context.ShareLinks.CountAsync(link => link.PartitionId == source.Id)).Should().Be(1);
        (await _context.ShareLinks.AnyAsync(link => link.PartitionId == copyId)).Should().BeFalse();
    }

    [Fact]
    public async Task DemotePartition_WrapsSourceRootsAndPreservesDestinationChecklist()
    {
        var destination = await SeedPartition("Destination", checklist: true);
        var source = await SeedPartition("Source", checklist: false);
        var parent = await SeedNode(destination.Id, 1, 4, "parent");
        var existingChild = await SeedNode(destination.Id, 2, 3, "existing");
        var after = await SeedNode(destination.Id, 5, 6, "after");
        var sourceRoot = await SeedNode(source.Id, 1, 4, "source-root", complete: true);
        var sourceChild = await SeedNode(source.Id, 2, 3, "source-child", complete: true);
        var sourceOtherRoot = await SeedNode(source.Id, 5, 6, "source-other");

        var wrapperId = await _repository.DemotePartition(
            _ownerId,
            source.Id,
            destination.Id,
            parent.Id,
            existingChild.Id);

        var wrapper = await _context.Nodes.SingleAsync(node =>
            node.PartitionId == destination.Id && node.Label == "Source");
        wrapper.Id.Should().Be(wrapperId);
        wrapper.Left.Should().Be(2);
        wrapper.Right.Should().Be(9);
        var movedRoot = await _context.Nodes.SingleAsync(node => node.Id == sourceRoot.Id);
        movedRoot.PartitionId.Should().Be(destination.Id);
        movedRoot.Left.Should().Be(3);
        movedRoot.Right.Should().Be(6);
        movedRoot.Complete.Should().BeTrue();
        var movedChild = await _context.Nodes.SingleAsync(node => node.Id == sourceChild.Id);
        movedChild.Left.Should().Be(4);
        movedChild.Right.Should().Be(5);
        var movedOtherRoot = await _context.Nodes.SingleAsync(node => node.Id == sourceOtherRoot.Id);
        movedOtherRoot.Left.Should().Be(7);
        movedOtherRoot.Right.Should().Be(8);
        var preservedChild = await _context.Nodes.SingleAsync(node => node.Id == existingChild.Id);
        preservedChild.Left.Should().Be(10);
        preservedChild.Right.Should().Be(11);
        var preservedParent = await _context.Nodes.SingleAsync(node => node.Id == parent.Id);
        preservedParent.Left.Should().Be(1);
        preservedParent.Right.Should().Be(12);
        var preservedAfter = await _context.Nodes.SingleAsync(node => node.Id == after.Id);
        preservedAfter.Left.Should().Be(13);
        preservedAfter.Right.Should().Be(14);
        (await _context.Partitions.AnyAsync(item => item.Id == source.Id)).Should().BeFalse();
        (await _context.Partitions.SingleAsync(item => item.Id == destination.Id)).Checklist.Should().BeTrue();
    }

    [Fact]
    public async Task DemotePartition_EmptyPartitionCreatesEmptyWrapperAtRoot()
    {
        var destination = await SeedPartition("Destination");
        var source = await SeedPartition("Empty source");
        var destinationRoot = await SeedNode(destination.Id, 1, 2, "existing");

        var wrapperId = await _repository.DemotePartition(
            _ownerId,
            source.Id,
            destination.Id,
            null,
            null);

        var nodes = await _context.Nodes
            .Where(node => node.PartitionId == destination.Id)
            .OrderBy(node => node.Left)
            .ToListAsync();
        nodes.Should().HaveCount(2);
        nodes[0].Id.Should().Be(destinationRoot.Id);
        nodes[0].Left.Should().Be(1);
        nodes[0].Right.Should().Be(2);
        nodes[1].Label.Should().Be("Empty source");
        nodes[1].Id.Should().Be(wrapperId);
        nodes[1].Left.Should().Be(3);
        nodes[1].Right.Should().Be(4);
        (await _context.Partitions.AnyAsync(partition => partition.Id == source.Id)).Should().BeFalse();
    }

    [Fact]
    public async Task MoveNode_RejectsMovingNodeIntoItsDescendantWithoutChangingData()
    {
        var partition = await SeedPartition("Partition");
        var root = await SeedNode(partition.Id, 1, 4, "root");
        var child = await SeedNode(partition.Id, 2, 3, "child");

        var act = () => _repository.MoveNode(_ownerId, root.Id, partition.Id, child.Id, null);

        await act.Should().ThrowAsync<InvalidOperationException>();
        var nodes = await _context.Nodes.OrderBy(node => node.Left).ToListAsync();
        nodes.Select(node => (node.Id, node.Left, node.Right)).Should().Equal(
            (root.Id, 1, 4),
            (child.Id, 2, 3));
    }

    [Fact]
    public async Task MoveNode_RollsBackDatabaseChangesWhenSaveFails()
    {
        var source = await SeedPartition("Source");
        var destination = await SeedPartition("Destination");
        var moving = await SeedNode(source.Id, 1, 2, "moving");
        var destinationNode = await SeedNode(destination.Id, 1, 2, "destination");
        await _context.Database.ExecuteSqlRawAsync(
            "CREATE TRIGGER FailNodeUpdate BEFORE UPDATE ON Node BEGIN SELECT RAISE(ABORT, 'simulated update failure'); END;");

        var act = () => _repository.MoveNode(_ownerId, moving.Id, destination.Id, null, destinationNode.Id);

        await act.Should().ThrowAsync<DbUpdateException>();
        var persistedMoving = await _context.Nodes
            .AsNoTracking()
            .SingleAsync(node => node.Id == moving.Id);
        persistedMoving.PartitionId.Should().Be(source.Id);
        persistedMoving.Left.Should().Be(1);
        persistedMoving.Right.Should().Be(2);
        var persistedDestination = await _context.Nodes
            .AsNoTracking()
            .SingleAsync(node => node.Id == destinationNode.Id);
        persistedDestination.Left.Should().Be(1);
        persistedDestination.Right.Should().Be(2);
    }

    [Fact]
    public async Task MoveNode_RejectsDestinationNotOwnedByUser()
    {
        var source = await SeedPartition("Source");
        var moving = await SeedNode(source.Id, 1, 2, "moving");
        var otherOwnerId = Guid.NewGuid();
        _context.Users.Add(new UserEntity
        {
            Id = otherOwnerId,
            Subject = Guid.NewGuid().ToString(),
            Email = "other-tree-tests@example.test",
            Name = "Other User",
        });
        var otherPartition = new PartitionEntity
        {
            Id = Guid.NewGuid(),
            OwnerId = otherOwnerId,
            Label = "Other",
        };
        _context.Partitions.Add(otherPartition);
        await _context.SaveChangesAsync();

        var act = () => _repository.MoveNode(_ownerId, moving.Id, otherPartition.Id, null, null);

        await act.Should().ThrowAsync<KeyNotFoundException>();
        var persistedNode = await _context.Nodes.AsNoTracking().SingleAsync(node => node.Id == moving.Id);
        persistedNode.PartitionId.Should().Be(source.Id);
        persistedNode.Left.Should().Be(1);
        persistedNode.Right.Should().Be(2);
    }

    private async Task<PartitionEntity> SeedPartition(string label, bool checklist = false, int order = 0)
    {
        var partition = new PartitionEntity
        {
            Id = Guid.NewGuid(),
            OwnerId = _ownerId,
            Label = label,
            Description = $"{label} description",
            Checklist = checklist,
            Order = order,
        };
        _context.Partitions.Add(partition);
        await _context.SaveChangesAsync();
        return partition;
    }

    private async Task<NodeEntity> SeedNode(
        Guid partitionId,
        int left,
        int right,
        string label,
        bool complete = false,
        bool deleted = false)
    {
        var node = new NodeEntity
        {
            Id = Guid.NewGuid(),
            PartitionId = partitionId,
            Left = left,
            Right = right,
            Label = label,
            Description = $"{label} description",
            Complete = complete,
            CompletedOn = complete ? DateTimeOffset.UtcNow : null,
            Deleted = deleted,
        };
        _context.Nodes.Add(node);
        await _context.SaveChangesAsync();
        return node;
    }

    public void Dispose()
    {
        _context.Dispose();
        _connection.Dispose();
    }
}
