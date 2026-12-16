/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.constant.MerchantGroupCodes;
import com.mftb.admin.constant.SettleStatus;
import com.mftb.admin.dto.MerchantApplyRequest;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.service.impl.MerchantApplyServiceImpl;
import com.mftb.admin.util.BizSeqService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 免登入驻申请落库的特征回归。
 * <p>锁住三件事：申请人决定不了集团/编码/状态/操作人（全部服务端固定）、
 * 业务频道走白名单、同一电话+门店名不重复落库。
 */
class MerchantApplyServiceImplTest {

    private BizStoreMapper storeMapper;
    private BizMerchantGroupMapper groupMapper;
    private BizSeqService bizSeqService;
    private MerchantApplyServiceImpl service;

    @BeforeEach
    void setUp() {
        storeMapper = mock(BizStoreMapper.class);
        groupMapper = mock(BizMerchantGroupMapper.class);
        bizSeqService = mock(BizSeqService.class);

        BizMerchantGroup pending = new BizMerchantGroup();
        pending.setId(99L);
        pending.setGroupCode(MerchantGroupCodes.PENDING_ASSIGN);
        when(groupMapper.selectOne(any())).thenReturn(pending);
        when(storeMapper.selectCount(any())).thenReturn(0L);
        when(bizSeqService.nextStoreCode()).thenReturn("MD000099");
        when(storeMapper.insert(any(BizStore.class))).thenReturn(1);

        service = new MerchantApplyServiceImpl(storeMapper, groupMapper, bizSeqService);
    }

    private static MerchantApplyRequest request(String channel) {
        MerchantApplyRequest request = new MerchantApplyRequest();
        request.setContact("陳志明");
        request.setPhone("66123388");
        request.setStoreName("海灣茶餐廳");
        request.setAddress("氹仔舊城區地堡街 88 號");
        request.setBizChannel(channel);
        request.setCaptchaToken("token");
        return request;
    }

    @Test
    @DisplayName("合法申请落成「申請中」门店：集团、编码、状态由服务端固定，操作人留空")
    void applyPersistsApplyingStore() {
        service.apply(request("1"));

        ArgumentCaptor<BizStore> captor = ArgumentCaptor.forClass(BizStore.class);
        verify(storeMapper).insert(captor.capture());
        BizStore saved = captor.getValue();
        assertEquals(99L, saved.getGroupId(), "必须挂待分配集團，不能由申请人指定");
        assertEquals("MD000099", saved.getStoreCode());
        assertEquals(SettleStatus.APPLYING, saved.getSettleStatus());
        assertEquals("1", saved.getBizChannel());
        assertEquals("+85366123388", saved.getBossPhone(), "国家码由服务端拼，避免同号两种写法");
        assertEquals("陳志明", saved.getSettleContact());
        assertEquals("海灣茶餐廳", saved.getStoreName());
        assertEquals("氹仔舊城區地堡街 88 號", saved.getAddress());
        assertNotNull(saved.getSettleAt(), "申请提交时间必须落库");
        assertNull(saved.getSettleOperator(), "操作人留空，等真正跟进的人来写");
        assertEquals(0, saved.getDeleted());
    }

    @Test
    @DisplayName("非法业务频道一律 422，不落库")
    void applyRejectsUnknownChannel() {
        BusinessException error = assertThrows(BusinessException.class, () -> service.apply(request("delivery")));

        assertEquals(422, error.getCode());
        verify(storeMapper, never()).insert(any(BizStore.class));
    }

    @Test
    @DisplayName("同电话 + 同门店名重复提交被拒：免登入口没有登录态可依赖，幂等只能靠业务键")
    void applyRejectsDuplicate() {
        when(storeMapper.selectCount(any())).thenReturn(1L);

        BusinessException error = assertThrows(BusinessException.class, () -> service.apply(request("3")));

        assertEquals(409, error.getCode());
        verify(storeMapper, never()).insert(any(BizStore.class));
    }

    @Test
    @DisplayName("待分配集團缺失时宁可 500 也不凭空造集团")
    void applyFailsWhenPendingGroupMissing() {
        when(groupMapper.selectOne(any())).thenReturn(null);

        BusinessException error = assertThrows(BusinessException.class, () -> service.apply(request("2")));

        assertEquals(500, error.getCode());
        verify(storeMapper, never()).insert(any(BizStore.class));
    }
}
