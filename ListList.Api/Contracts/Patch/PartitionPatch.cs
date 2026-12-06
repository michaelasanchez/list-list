namespace ListList.Api.Contracts.Patch;

public class PartitionPatch
{
    public bool? Checklist { get; set; }
    public bool? Complete { get; set; }

    public string? Label { get; set; }
    public string? Description { get; set; }
}
