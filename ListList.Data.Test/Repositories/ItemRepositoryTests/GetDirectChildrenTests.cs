using FluentAssertions;

namespace ListList.Data.Test.Repositories.ItemRepositoryTests;

public class GetDirectChildrenTests : BaseNodeRepositoryTest
{
    [Fact]
    public async Task GetDirectChildren_ReturnsOrderedRootsOrOnlyDirectChildren()
    {
        var partitionId = Guid.NewGuid();
        var otherPartitionId = Guid.NewGuid();
        var root = await SeedNode(partitionId, 1, 8);
        var firstChild = await SeedNode(partitionId, 2, 5);
        var grandchild = await SeedNode(partitionId, 3, 4);
        var secondChild = await SeedNode(partitionId, 6, 7);
        var secondRoot = await SeedNode(partitionId, 9, 10);
        await SeedNode(otherPartitionId, 1, 2);

        var roots = await _repository.GetDirectChildren(partitionId, null);
        var children = await _repository.GetDirectChildren(partitionId, root.Id);

        roots.Select(node => node.Id).Should().Equal(root.Id, secondRoot.Id);
        roots.All(node => node.ParentId is null).Should().BeTrue();
        children.Select(node => node.Id).Should().Equal(firstChild.Id, secondChild.Id);
        children.All(node => node.ParentId == root.Id).Should().BeTrue();
        children.Should().NotContain(node => node.Id == grandchild.Id);
    }
}
