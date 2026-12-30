/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.entity.SaleTag;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.DeliveryProductMapper;
import com.mftb.admin.mapper.GroupbuyProductMapper;
import com.mftb.admin.mapper.SaleTagMapper;
import com.mftb.admin.mapper.SaleTagRelMapper;
import com.mftb.admin.service.impl.SaleTagServiceImpl;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;
import java.util.stream.LongStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 商品售卖标签服务契约（P1 数据源）：
 * 1) 单商品每频道 ≤10、去重、标签存在/频道一致/启用、商品归属全部服务端裁决；
 * 2) 频道非法直接拒；越频道（有他线菜单但无本线权限）由 assertLine 403；
 * 3) 字典删除受引用计数守卫。
 */
class SaleTagServiceTest {

    private static final int CHANNEL_GROUPBUY = 3;

    private SaleTagMapper tagMapper;
    private SaleTagRelMapper relMapper;
    private DeliveryProductMapper deliveryProductMapper;
    private GroupbuyProductMapper groupbuyProductMapper;
    private OperatorResolver operatorResolver;
    private PermissionService permissionService;
    private SaleTagService service;

    @BeforeEach
    void setUp() {
        tagMapper = mock(SaleTagMapper.class);
        relMapper = mock(SaleTagRelMapper.class);
        deliveryProductMapper = mock(DeliveryProductMapper.class);
        groupbuyProductMapper = mock(GroupbuyProductMapper.class);
        operatorResolver = mock(OperatorResolver.class);
        permissionService = mock(PermissionService.class);
        when(operatorResolver.currentOperatorName()).thenReturn("測試員");
        service = new SaleTagServiceImpl(tagMapper, relMapper, deliveryProductMapper,
                groupbuyProductMapper, operatorResolver, permissionService);
        // 默认登录并授予本线权限，让各用例只暴露待验证的那一条裁决
        loginAsUser();
        when(permissionService.hasPermission(any(), any(), any())).thenReturn(true);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private void loginAsUser() {
        SysUser user = new SysUser();
        user.setId(1L);
        UsernamePasswordAuthenticationToken auth =
                new UsernamePasswordAuthenticationToken("MF00001", null, List.of());
        auth.setDetails(user);
        SecurityContextHolder.getContext().setAuthentication(auth);
    }

    private void groupbuyProductExists() {
        when(groupbuyProductMapper.selectById(any())).thenReturn(new GroupbuyProduct());
    }

    private SaleTag tag(long id, int channel, int status) {
        SaleTag tag = new SaleTag();
        tag.setId(id);
        tag.setBizChannel(channel);
        tag.setStatus(status);
        return tag;
    }

    @Test
    @DisplayName("赋值：单商品超过 10 个标签服务端拒绝")
    void rejectsOverTen() {
        groupbuyProductExists();
        List<Long> ids = LongStream.rangeClosed(1, 11).boxed().toList();
        BusinessException e = assertThrows(BusinessException.class,
                () -> service.replaceAssignment(CHANNEL_GROUPBUY, 100L, ids));
        assertTrue(e.getMessage().contains("10"));
    }

    @Test
    @DisplayName("赋值：重复选择被拒")
    void rejectsDuplicate() {
        groupbuyProductExists();
        BusinessException e = assertThrows(BusinessException.class,
                () -> service.replaceAssignment(CHANNEL_GROUPBUY, 100L, List.of(5L, 5L)));
        assertTrue(e.getMessage().contains("重複"));
    }

    @Test
    @DisplayName("赋值：标签不属于当前频道被拒")
    void rejectsChannelMismatch() {
        groupbuyProductExists();
        when(tagMapper.selectBatchIds(anyList())).thenReturn(List.of(tag(5L, 1, 1)));
        BusinessException e = assertThrows(BusinessException.class,
                () -> service.replaceAssignment(CHANNEL_GROUPBUY, 100L, List.of(5L)));
        assertTrue(e.getMessage().contains("頻道"));
    }

    @Test
    @DisplayName("赋值：标签不存在被拒")
    void rejectsMissingTag() {
        groupbuyProductExists();
        when(tagMapper.selectBatchIds(anyList())).thenReturn(List.of());
        BusinessException e = assertThrows(BusinessException.class,
                () -> service.replaceAssignment(CHANNEL_GROUPBUY, 100L, List.of(5L)));
        assertTrue(e.getMessage().contains("不存在"));
    }

    @Test
    @DisplayName("赋值：标签已停用不可绑定")
    void rejectsDisabledTag() {
        groupbuyProductExists();
        when(tagMapper.selectBatchIds(anyList())).thenReturn(List.of(tag(5L, CHANNEL_GROUPBUY, 2)));
        BusinessException e = assertThrows(BusinessException.class,
                () -> service.replaceAssignment(CHANNEL_GROUPBUY, 100L, List.of(5L)));
        assertTrue(e.getMessage().contains("停用"));
    }

    @Test
    @DisplayName("赋值：商品不属于当前频道被拒")
    void rejectsMissingProduct() {
        when(groupbuyProductMapper.selectById(any())).thenReturn(null);
        BusinessException e = assertThrows(BusinessException.class,
                () -> service.replaceAssignment(CHANNEL_GROUPBUY, 100L, List.of(5L)));
        assertTrue(e.getMessage().contains("商品"));
    }

    @Test
    @DisplayName("非法业务频道直接拒")
    void rejectsInvalidChannel() {
        BusinessException e = assertThrows(BusinessException.class,
                () -> service.replaceAssignment(9, 100L, List.of(5L)));
        assertTrue(e.getMessage().contains("頻道"));
    }

    @Test
    @DisplayName("越频道操作：有粗门禁但无本线菜单权限 → 403")
    void rejectsCrossLineWithoutLinePermission() {
        when(permissionService.hasPermission(any(), any(), any())).thenReturn(false);
        BusinessException e = assertThrows(BusinessException.class,
                () -> service.replaceAssignment(CHANNEL_GROUPBUY, 100L, List.of(5L)));
        assertTrue(e.getMessage().contains("權限"));
    }

    @Test
    @DisplayName("字典删除：仍被商品绑定时拒绝")
    void deleteRejectsWhenReferenced() {
        when(tagMapper.selectById(9L)).thenReturn(tag(9L, CHANNEL_GROUPBUY, 1));
        when(relMapper.selectCount(any())).thenReturn(2L);
        BusinessException e = assertThrows(BusinessException.class, () -> service.deleteTag(9L));
        assertTrue(e.getMessage().contains("綁定"));
    }

    @Test
    @DisplayName("合法赋值：清空后按入参顺序整批写入")
    void successReplaceInsertsOrdered() {
        groupbuyProductExists();
        when(tagMapper.selectBatchIds(anyList())).thenReturn(List.of(tag(7L, CHANNEL_GROUPBUY, 1)));
        service.replaceAssignment(CHANNEL_GROUPBUY, 100L, List.of(7L));
        verify(relMapper, times(1)).delete(any());
        ArgumentCaptor<com.mftb.admin.entity.SaleTagRel> captor =
                ArgumentCaptor.forClass(com.mftb.admin.entity.SaleTagRel.class);
        verify(relMapper).insert(captor.capture());
        assertEquals(7L, captor.getValue().getTagId());
        assertEquals(CHANNEL_GROUPBUY, captor.getValue().getBizChannel());
        assertEquals(100L, captor.getValue().getProductId());
    }
}
