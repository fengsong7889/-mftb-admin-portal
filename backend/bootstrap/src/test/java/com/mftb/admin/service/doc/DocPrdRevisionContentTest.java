/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE。
 */
package com.mftb.admin.service.doc;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.common.BusinessException;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static com.mftb.admin.service.doc.DocPrdRevisionContent.*;

class DocPrdRevisionContentTest {
    private ObjectNode sample() {
        return snapshot("標題","簡介",read("""
            [{"id":"s1","title":"第一章","caption":"圖注","figureImage":"asset:8","blocks":[
              {"id":"b1","type":"p","text":"abcd"},
              {"id":"b2","type":"table","text":"","rows":[["甲","乙","丙"],["1","2","3"]]},
              {"id":"b3","type":"math","text":"x^2"}]},
             {"id":"s2","title":"第二章","caption":"","blocks":[]}]
            """));
    }
    @Test void canonicalHashIgnoresJsonObjectFieldOrderButIncludesAllTableCells() {
        assertEquals(hash(read("{\"b\":2,\"a\":1}")),hash(read("{\"a\":1,\"b\":2}")));
        ObjectNode old=sample(), next=old.deepCopy();
        ((com.fasterxml.jackson.databind.node.ArrayNode)next.path("sections").get(0).path("blocks").get(1).path("rows").get(1)).set(1,read("\"中間列更新\""));
        assertNotEquals(hash(old),hash(next));
        var changes=changes(view(old),view(next));
        assertEquals(1,changes.size());
        assertEquals("block:b2",changes.get(0).key());
        assertEquals(java.util.List.of("modified"),changes.get(0).kinds());
    }
    @Test void formatsAndFormulaAreNotLostInPlainTextComparison() {
        ObjectNode old=sample(), next=old.deepCopy();
        ObjectNode block=(ObjectNode)next.path("sections").get(0).path("blocks").get(0);
        block.set("formats",read("[{\"start\":0,\"end\":2,\"bold\":true}]"));
        assertEquals(java.util.List.of("formatted"),changes(view(old),view(next)).get(0).kinds());
        ((ObjectNode)next.path("sections").get(0).path("blocks").get(2)).put("text","x^3");
        assertEquals(2,changes(view(old),view(next)).size());
    }
    @Test void insertingBlockDoesNotMarkAllFollowingBlocksAsMoved() {
        ObjectNode old=sample(), next=old.deepCopy();
        var blocks=(com.fasterxml.jackson.databind.node.ArrayNode)next.path("sections").get(0).path("blocks");
        blocks.insert(0,read("{\"id\":\"new\",\"type\":\"p\",\"text\":\"新增\"}"));
        var changes=changes(view(old),view(next));
        assertEquals(1,changes.size());
        assertEquals(java.util.List.of("added"),changes.get(0).kinds());
    }
    @Test void crossSectionMoveIsNotDeleteAndAdd() {
        ObjectNode old=sample(), next=old.deepCopy();
        var blocks=(com.fasterxml.jackson.databind.node.ArrayNode)next.path("sections").get(0).path("blocks");
        JsonNode moved=blocks.remove(0);
        ((com.fasterxml.jackson.databind.node.ArrayNode)next.path("sections").get(1).path("blocks")).add(moved);
        var changes=changes(view(old),view(next));
        assertEquals(1,changes.size());
        assertEquals(java.util.List.of("moved"),changes.get(0).kinds());
        assertEquals("s1",changes.get(0).beforeSectionId());
        assertEquals("s2",changes.get(0).sectionId());
    }
    @Test void sectionNameOrderImageCaptionTitleAndSummaryAllParticipate() {
        ObjectNode old=sample(), next=old.deepCopy();
        next.put("title","新標題"); next.put("summary","新簡介");
        ObjectNode section=(ObjectNode)next.path("sections").get(0);
        section.put("title","新章名"); section.put("caption","新圖注"); section.put("figureAsset",9);
        assertEquals(2,changes(view(old),view(next)).size());
        assertEquals("asset:9",view(next).sections().get(0).path("figureImage").asText());
        assertFalse(view(next).sections().get(0).has("figureAsset"));
        assertTrue(next.path("sections").get(0).has("figureAsset"),"装饰出参不得修改已存快照");
    }
    @Test void editorDefaultValuesDoNotCreateSpuriousRevision() {
        ObjectNode old=snapshot("T","",read("[{\"id\":\"s\",\"title\":\"S\",\"blocks\":[{\"id\":\"h\",\"type\":\"h3\",\"text\":\"T\"}]}]"));
        ObjectNode next=snapshot("T","",read("[{\"id\":\"s\",\"title\":\"S\",\"caption\":\"\",\"blocks\":[{\"id\":\"h\",\"type\":\"h3\",\"text\":\"T\",\"headingLevel\":3,\"formats\":[],\"lists\":[]}]}]"));
        assertEquals(old,next);
        assertEquals(hash(old),hash(next));
    }
    @Test void repeatedSectionIdsAreRejectedBeforeDiff() {
        assertThrows(BusinessException.class,() -> snapshot("T","",read("[{\"id\":\"s\",\"title\":\"A\"},{\"id\":\"s\",\"title\":\"B\"}]")));
    }
}
