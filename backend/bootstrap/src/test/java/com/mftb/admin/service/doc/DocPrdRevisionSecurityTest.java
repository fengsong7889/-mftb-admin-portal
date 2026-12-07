/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE。
 */
package com.mftb.admin.service.doc;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DocPrdBookDTO.DraftSave;
import com.mftb.admin.dto.DocPrdBookDTO.StatusChange;
import com.mftb.admin.dto.DocPrdRevisionDTO.ContentSave;
import com.mftb.admin.dto.DocPrdRevisionDTO.Restore;
import com.mftb.admin.entity.SysUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import java.time.LocalDateTime;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class DocPrdRevisionSecurityTest {
    private DocPrdBookStore store;
    private DocNativeAccess access;
    private JdbcTemplate jdbc;
    private DocPrdRevisionService service;
    private final ObjectMapper json=new ObjectMapper();
    @BeforeEach void init() {
        store=mock(DocPrdBookStore.class); access=mock(DocNativeAccess.class); jdbc=mock(JdbcTemplate.class);
        when(store.jdbc()).thenReturn(jdbc);
        SysUser actor=new SysUser(); actor.setId(7L); actor.setName("测试用户");
        when(access.user()).thenReturn(actor);
        when(store.lockVersion("v")).thenReturn(row(2,null));
        service=new DocPrdRevisionService(store,access,mock(DocPrdAssetService.class),json);
    }
    private DocPrdBookStore.VersionRow row(int status,LocalDateTime published) {
        return new DocPrdBookStore.VersionRow(1,2,"p","v","V1.0.0","T","","feature",status,"A",published,
                LocalDateTime.now(),LocalDateTime.now(),4,null,"[]");
    }
    @Test void viewAndEditAndHumanAllRequiredForHistory() {
        doThrow(new BusinessException(403,"denied")).when(access).menu("doc-prd-library","edit");
        assertEquals(403,assertThrows(BusinessException.class,() -> service.detail("v",0)).getCode());
        verify(access).menu("doc-prd-library","view");
        verify(store,never()).versionByKey(anyString());
    }
    @Test void integrationIdentityCannotRestoreEvenWithMenuPermission() {
        doThrow(new BusinessException(403,"human required")).when(access).human();
        assertEquals(403,assertThrows(BusinessException.class,() -> service.restore("v",0,new Restore(4,UUID.randomUUID().toString(),""))).getCode());
        verify(store,never()).lockVersion(anyString());
    }
    @Test void writeControlsAreRequiredInsideServiceNotOnlyController() {
        assertEquals(400,assertThrows(BusinessException.class,() -> service.savePublished("v",new ContentSave("T","",json.createArrayNode(),null,"bad",""))).getCode());
        verify(store,never()).lockVersion(anyString());
    }
    @Test void staleWriteDoesNotTouchContentOrHistory() {
        assertEquals(409,assertThrows(BusinessException.class,() -> service.savePublished("v",new ContentSave("T","",json.createArrayNode(),3,UUID.randomUUID().toString(),""))).getCode());
        verify(jdbc,never()).update(anyString(),any(Object[].class));
        verify(store,never()).insert(anyString(),any(Object[].class));
    }
    @Test void cannotDowngradePublishedToDraftOrEditArchived() {
        assertEquals(409,assertThrows(BusinessException.class,() -> service.changeStatus("v",new StatusChange("draft",4,UUID.randomUUID().toString()))).getCode());
        when(store.lockVersion("v")).thenReturn(row(3,LocalDateTime.now()));
        assertEquals(409,assertThrows(BusinessException.class,() -> service.savePublished("v",new ContentSave("T","",json.createArrayNode(),4,UUID.randomUUID().toString(),""))).getCode());
    }
    @Test void legacyDraftWithPublicationMarkerCannotBypassHistory() {
        when(store.lockVersion("v")).thenReturn(row(1,LocalDateTime.now()));
        assertEquals(409,assertThrows(BusinessException.class,() -> service.saveDraft("v",new DraftSave("T",json.createArrayNode(),4))).getCode());
        verify(store,never()).insert(anyString(),any(Object[].class));
    }
    @Test void publishedContentCannotUseDraftEndpoint() {
        assertEquals(409,assertThrows(BusinessException.class,() -> service.saveDraft("v",new DraftSave("T",json.createArrayNode(),4))).getCode());
    }
    @Test void httpContractsRejectMissingConcurrencyAndInvalidOperationIds() {
        try (var factory=jakarta.validation.Validation.buildDefaultValidatorFactory()) {
            var validator=factory.getValidator();
            assertFalse(validator.validate(new StatusChange("published",null,"")).isEmpty());
            assertFalse(validator.validate(new DraftSave("T",json.createArrayNode(),null,"invalid-operation!","")).isEmpty());
            assertFalse(validator.validate(new Restore(-1,"short","")).isEmpty());
        }
    }
}
