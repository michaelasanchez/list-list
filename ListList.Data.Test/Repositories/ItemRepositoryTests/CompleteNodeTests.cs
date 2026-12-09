using FluentAssertions;

namespace ListList.Data.Test.Repositories.ItemRepositoryTests;

public class CompleteNodeTests : BaseNodeRepositoryTest
{
    [Fact]
    public async Task CompleteNode_MovesSubtreeAfterUncompletedSiblingsAndBeforeCompletedSiblings()
    {
        var partitionId = _fixture.Create<Guid>();
        var parent = await SeedNode(partitionId, 1, 10);
        var uncompletedSibling = await SeedNode(partitionId, 2, 3);
        var completedSibling = await SeedNode(partitionId, 4, 5);
        var node = await SeedNode(partitionId, 6, 9);
        var descendant = await SeedNode(partitionId, 7, 8);
        var otherRoot = await SeedNode(partitionId, 11, 12);

        completedSibling.Complete = true;
        await _context.SaveChangesAsync();

        await _repository.CompleteNode(node.Id);

        node.Complete.Should().BeTrue();
        node.Left.Should().Be(4);
        node.Right.Should().Be(7);
        descendant.Left.Should().Be(5);
        descendant.Right.Should().Be(6);
        uncompletedSibling.Left.Should().Be(2);
        uncompletedSibling.Right.Should().Be(3);
        completedSibling.Left.Should().Be(8);
        completedSibling.Right.Should().Be(9);
        parent.Left.Should().Be(1);
        parent.Right.Should().Be(10);
        otherRoot.Left.Should().Be(11);
        otherRoot.Right.Should().Be(12);
    }
}
