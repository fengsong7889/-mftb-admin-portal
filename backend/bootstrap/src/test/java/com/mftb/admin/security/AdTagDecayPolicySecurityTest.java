/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
package com.mftb.admin.security;

import com.mftb.admin.controller.AdTagDecayPolicyController;
import com.mftb.admin.service.AdTagDecayPolicyService;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(AdTagDecayPolicyController.class)
class AdTagDecayPolicySecurityTest extends SecurityTestBase {
    @MockBean private AdTagDecayPolicyService tagDecay;
    private static final String URL = "/api/ad/tag-decay-policy";
    private static final String UPDATE = "{\"expectedRevision\":1,\"values\":{}}";

    @Test
    void anonymousRequestsCannotReadOrWritePolicies() throws Exception {
        mockMvc.perform(get(URL)).andExpect(jsonPath("$.code").value(401));
        mockMvc.perform(put(URL + "/1").contentType(MediaType.APPLICATION_JSON).content(UPDATE))
                .andExpect(jsonPath("$.code").value(401));
        verifyNoInteractions(tagDecay);
    }

    @Test
    void viewPermissionDoesNotGrantEdit() throws Exception {
        grantPermission(viewerUser, "promotion-algorithm", "view");
        mockMvc.perform(authGet(URL, viewerUser)).andExpect(jsonPath("$.code").value(200));
        mockMvc.perform(authPut(URL + "/3", viewerUser).contentType(MediaType.APPLICATION_JSON).content(UPDATE))
                .andExpect(jsonPath("$.code").value(403));
        verify(tagDecay).current();
        verify(tagDecay, never()).update(anyString(), any());
    }

    @Test
    void deniedReadersCannotUseEffectiveOrHistoryEndpoints() throws Exception {
        denyAllPermissions(guestUser);
        mockMvc.perform(authGet(URL + "/effective?bizChannel=1", guestUser)).andExpect(jsonPath("$.code").value(403));
        mockMvc.perform(authGet(URL + "/revisions", guestUser)).andExpect(jsonPath("$.code").value(403));
        verifyNoInteractions(tagDecay);
    }

    @Test
    void v2EndpointsKeepTheSameReadAndEditBoundaries() throws Exception {
        String body = "{\"expectedRevision\":2,\"values\":{},\"scoringValues\":{\"userOrderProductPoints\":3}}";
        for (String path : new String[]{"/v2", "/v2/effective?bizChannel=1", "/v2/revisions"}) {
            mockMvc.perform(get(URL + path)).andExpect(jsonPath("$.code").value(401));
        }
        mockMvc.perform(put(URL + "/v2/1").contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(jsonPath("$.code").value(401));
        verifyNoInteractions(tagDecay);
        grantPermission(viewerUser, "promotion-algorithm", "view");
        mockMvc.perform(authGet(URL + "/v2", viewerUser)).andExpect(jsonPath("$.code").value(200));
        mockMvc.perform(authPut(URL + "/v2/1", viewerUser).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(jsonPath("$.code").value(403));
        verify(tagDecay, never()).updateV2(anyString(), any());
        denyAllPermissions(guestUser);
        mockMvc.perform(authGet(URL + "/v2/effective?bizChannel=3", guestUser)).andExpect(jsonPath("$.code").value(403));
        mockMvc.perform(authGet(URL + "/v2/revisions", guestUser)).andExpect(jsonPath("$.code").value(403));
        grantPermission(viewerUser, "promotion-algorithm", "edit");
        mockMvc.perform(authPut(URL + "/v2/1", viewerUser).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(jsonPath("$.code").value(200));
        verify(tagDecay).updateV2(eq("1"), argThat(node -> node.path("scoringValues").path("userOrderProductPoints").asInt() == 3));
    }

    @Test
    void v3EndpointsKeepTheSameReadAndEditBoundaries() throws Exception {
        String body = "{\"expectedRevision\":2,\"values\":{},\"scoringValues\":{\"userOrderTagCapLimit\":null}}";
        for (String path : new String[]{"/v3", "/v3/effective?bizChannel=1", "/v3/revisions"}) {
            mockMvc.perform(get(URL + path)).andExpect(jsonPath("$.code").value(401));
        }
        mockMvc.perform(put(URL + "/v3/1").contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(jsonPath("$.code").value(401));
        verifyNoInteractions(tagDecay);
        grantPermission(viewerUser, "promotion-algorithm", "view");
        mockMvc.perform(authGet(URL + "/v3", viewerUser)).andExpect(jsonPath("$.code").value(200));
        mockMvc.perform(authPut(URL + "/v3/1", viewerUser).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(jsonPath("$.code").value(403));
        verify(tagDecay, never()).updateV3(anyString(), any());
        denyAllPermissions(guestUser);
        mockMvc.perform(authGet(URL + "/v3/effective?bizChannel=3", guestUser)).andExpect(jsonPath("$.code").value(403));
        mockMvc.perform(authGet(URL + "/v3/revisions", guestUser)).andExpect(jsonPath("$.code").value(403));
        grantPermission(viewerUser, "promotion-algorithm", "edit");
        mockMvc.perform(authPut(URL + "/v3/2", viewerUser).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(jsonPath("$.code").value(200));
        verify(tagDecay).updateV3(eq("2"), argThat(node -> node.path("expectedRevision").asInt() == 2
                && node.path("scoringValues").path("userOrderTagCapLimit").isNull()));
    }

    @Test
    void editorUsesDedicatedSaveEndpoint() throws Exception {
        grantPermission(viewerUser, "promotion-algorithm", "edit");
        mockMvc.perform(authPut(URL + "/3", viewerUser).contentType(MediaType.APPLICATION_JSON).content(UPDATE))
                .andExpect(jsonPath("$.code").value(200));
        verify(tagDecay).update(eq("3"), argThat(node -> node.get("expectedRevision").intValue() == 1));
    }
}
