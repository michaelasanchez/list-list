namespace ListList.Data.Models.Resources;

public class NodeResource
{
    public Guid? Id { get; set; }
    public string? Label { get; set; }
    public string? Description { get; set; }

    public bool? Complete { get; set; }
    public bool? Checklist { get; set; }
    public DateTimeOffset? CompletedOn { get; set; }

    public int Left { get; set; }
    public int Right { get; set; }

    public int Depth { get; set; }
    public int Index { get; set; }

    public Guid PartitionId { get; set; }
    public Guid? ParentId { get; set; }
    public List<Guid> ChildrenIds { get; set; } = [];

    public bool IsParent { get; set; }
    public int ChildCount { get; set; }
    public int DescendantCount { get; set; }
}
