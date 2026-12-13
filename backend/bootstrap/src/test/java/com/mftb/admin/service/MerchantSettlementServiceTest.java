/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.MerchantSettlementVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.service.impl.MerchantSettlementServiceImpl;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 商家入驻视图的特征回归（批次 1 切片 D）。
 * <p>锁住「入驻由门店派生」的状态机：跟进只能对已入驻门店、标记入驻不可重复、
 * 未入驻商家页禁止删除已入驻门店——这三条一旦放宽，两个菜单就会出现互相看不到的数据。
 */
class MerchantSettlementServiceTest {

    private BizStoreMapper storeMapper;
    private BizMerchantGroupMapper groupMapper;
    private OperatorResolver operatorResolver;
    private MerchantSettlementServiceImpl service;

    @BeforeEach
    void setUp() {
        storeMapper = mock(BizStoreMapper.class);
        groupMapper = mock(BizMerchantGroupMapper.class);
        operatorResolver = mock(OperatorResolver.class);
        when(operatorResolver.currentOperatorName()).thenReturn("運營主管");
        service = new MerchantSettlementServiceImpl(storeMapper, groupMapper, operatorResolver);
    }

    private static BizStore store(long id, int settleStatus) {
        BizStore store = new BizStore();
        store.setId(id);
        store.setGroupId(7L);
        store.setStoreCode("MD000" + id);
        store.setStoreName("海灣茶餐廳（氹仔店）");
        store.setBrand("mFood");
        store.setBizChannel("1");
        store.setBossPhone("853-6612 3388");
        store.setSettleContact("陳志明");
        store.setAddress("氹仔舊城區地堡街 88 號");
        store.setSettleStatus(settleStatus);
        return store;
    }

    @Test
    @DisplayName("已入驻视图返回门店派生字段：联系人、电话复用、集团与品牌")
    void listSettledMapsDerivedFields() {
        BizStore settled = store(1L, 1);
        when(storeMapper.selectPage(any(), any())).thenAnswer(invocation -> {
            Page<BizStore> page = invocation.getArgument(0);
            page.setRecords(List.of(settled));
            page.setTotal(1L);
            return page;
        });
        BizMerchantGroup group = new BizMerchantGroup();
        group.setId(7L);
        group.setGroupCode("JT000001");
        group.setGroupName("海灣餐飲集團");
        when(groupMapper.selectBatchIds(any())).thenReturn(List.of(group));

        PageResult<MerchantSettlementVO> result = service.listSettled(null, null, 1, 10);

        assertEquals(1L, result.getTotal());
        MerchantSettlementVO vo = result.getRecords().get(0);
        assertEquals("JT000001", vo.getGroupCode());
        assertEquals("海灣餐飲集團", vo.getGroupName());
        assertEquals("陳志明", vo.getContact());
        // 联系电话复用老板电话，不再另设字段
        assertEquals("853-6612 3388", vo.getContactPhone());
        assertEquals("mFood", vo.getBrand());
    }

    @Test
    @DisplayName("跟进写备注+操作人+时间，且只作用于已入驻门店")
    void followRecordsOperatorAndTime() {
        BizStore settled = store(1L, 1);
        when(storeMapper.selectById(1L)).thenReturn(settled);

        service.follow(1L, "  已補齊登記證  ");

        ArgumentCaptor<BizStore> captor = ArgumentCaptor.forClass(BizStore.class);
        verify(storeMapper).updateById(captor.capture());
        assertEquals("已補齊登記證", captor.getValue().getSettleRemark());
        assertEquals("運營主管", captor.getValue().getSettleOperator());
        assertNotNull(captor.getValue().getSettleAt());
    }

    @Test
    @DisplayName("未入驻门店不能跟进：先标记入驻，避免造出无归属的跟进记录")
    void followRejectsUnsettledStore() {
        when(storeMapper.selectById(2L)).thenReturn(store(2L, 2));

        BusinessException error = assertThrows(BusinessException.class, () -> service.follow(2L, "跟進"));
        assertEquals(422, error.getCode());
        verify(storeMapper, never()).updateById(any(BizStore.class));
    }

    @Test
    @DisplayName("标记已入驻：状态置 1 并记录操作人与时间")
    void settleFlipsStatusToSettled() {
        BizStore unsettled = store(3L, 2);
        when(storeMapper.selectById(3L)).thenReturn(unsettled);

        MerchantSettlementVO vo = service.settle(3L);

        assertEquals(1, vo.getSettleStatus());
        assertEquals("運營主管", vo.getOperator());
        assertNotNull(vo.getOperatedAt());
    }

    @Test
    @DisplayName("重复标记已入驻被拒绝，避免覆盖首次入驻的操作人与时间")
    void settleRejectsAlreadySettled() {
        when(storeMapper.selectById(1L)).thenReturn(store(1L, 1));

        BusinessException error = assertThrows(BusinessException.class, () -> service.settle(1L));
        assertEquals(422, error.getCode());
        verify(storeMapper, never()).updateById(any(BizStore.class));
    }

    @Test
    @DisplayName("未入驻商家页只能删未入驻门店：已入驻门店须回门店管理删除")
    void deleteBlocksSettledStore() {
        when(storeMapper.selectById(1L)).thenReturn(store(1L, 1));

        BusinessException error = assertThrows(BusinessException.class, () -> service.deleteUnsettled(1L));
        assertEquals(422, error.getCode());
        verify(storeMapper, never()).deleteById(1L);
    }

    @Test
    @DisplayName("未入驻门店可删除（逻辑删除由 @TableLogic 触发）")
    void deleteAllowsUnsettledStore() {
        when(storeMapper.selectById(4L)).thenReturn(store(4L, 2));

        service.deleteUnsettled(4L);

        verify(storeMapper).deleteById(4L);
    }
}
