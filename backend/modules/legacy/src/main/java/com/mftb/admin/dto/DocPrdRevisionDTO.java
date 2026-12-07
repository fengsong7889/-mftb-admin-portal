/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE。
 */
package com.mftb.admin.dto;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;

/** 同版本修订契约；修改人、时间、序号和状态全部由服务端裁决。 */
public final class DocPrdRevisionDTO {
    private DocPrdRevisionDTO() {}

    public record ContentSave(
            @NotBlank @Size(max=200) String title,
            @NotNull @Size(max=500) String summary,
            @NotNull JsonNode sections,
            @NotNull @Min(0) Integer expectedRowVersion,
            @NotBlank @Pattern(regexp="[A-Za-z0-9_-]{16,64}") String operationId,
            @Size(max=200) String note) {}

    public record Restore(
            @NotNull @Min(0) Integer expectedRowVersion,
            @NotBlank @Pattern(regexp="[A-Za-z0-9_-]{16,64}") String operationId,
            @Size(max=200) String reason) {}

    public record Stats(int added, int removed, int modified, int moved, int formatted) {}
    public record Meta(long id, int no, Integer previousNo, int action, Integer restoredFromNo,
                       String author, String employeeNo, String time, Stats stats, String note) {}
    public record Snapshot(String title, String summary, JsonNode sections) {}
    public record Detail(Meta meta, Snapshot snapshot, String contentHash) {}
    public record Page(long total, int upperRevisionNo, Integer currentNo, int rowVersion,
                       String status, List<Meta> records) {}
    public record Change(String key, String scope, String sectionId, String sectionTitle,
                         String beforeSectionId, String beforeSectionTitle, List<String> kinds,
                         JsonNode before, JsonNode after, Integer beforeIndex, Integer afterIndex) {}
    public record Comparison(Detail from, Detail to, Stats stats, List<Change> changes, int rowVersion) {}
    public record WriteResult(DocPrdBookDTO.VersionDetail version, Integer revisionNo, boolean changed) {}
}
