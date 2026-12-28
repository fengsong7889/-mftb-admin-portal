/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.dto.GiftRecordVO;
import com.mftb.admin.entity.BizGiftRecord;
import com.mftb.admin.mapper.BizGiftConsumeMapper;
import com.mftb.admin.mapper.BizGiftRecordMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.security.StoreScopeGuard;
import com.mftb.admin.service.impl.GiftServiceImpl;
import com.mftb.admin.service.support.GiftApprovalSupport;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 推广赠送列表「剩餘天數」的效期口径。
 * <p>背景（2026-12-26 用户实测）：MD000009／mFood／盤活復蘇 在列表显示「1 天」，
 * 点进赠送明细才发现这 1 天的到期日是 2026-08-05——早过期了。聚合行把过期批次照样求和，
 * 而下单抵扣走的 {@code availableDays} 只认未过期批次，同一个数字两套口径，
 * 列表因此虚报可用额度（还会让「扣款」弹窗的 max 允许扣掉已过期的天数）。
 * <p>过期即等于没有：列表剩余天数必须与可抵扣余额完全一致。
 */
class GiftRemainingDaysExpiryTest {

    private static final long GROUP_ID = 1L;
    private static final long STORE_ID = 1L;
    private static final String BRAND = "mFood";
    private static final String AD_TYPE = "revival";

    private BizGiftRecordMapper giftRecordMapper;
    private GiftServiceImpl giftService;

    /** LambdaQueryWrapper 依赖实体 lambda 缓存；单测无 Spring 容器，需手动初始化表信息 */
    @BeforeAll
    static void initTableInfo() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, BizGiftRecord.class);
    }

    @BeforeEach
    void setUp() {
        giftRecordMapper = mock(BizGiftRecordMapper.class);
        giftService = new GiftServiceImpl(giftRecordMapper, mock(BizGiftConsumeMapper.class),
                mock(BizMerchantGroupMapper.class), mock(BizStoreMapper.class),
                mock(OperatorResolver.class), mock(WorkflowConfigService.class), mock(SysConfigService.class),
                mock(StoreScopeGuard.class), mock(GiftApprovalSupport.class), mock(FinApprovalService.class));
    }

    private BizGiftRecord record(long id, int total, int used, int remaining, LocalDate expireDate, int status) {
        BizGiftRecord record = new BizGiftRecord();
        record.setId(id);
        record.setGroupId(GROUP_ID);
        record.setStoreId(STORE_ID);
        record.setBrand(BRAND);
        record.setAdType(AD_TYPE);
        record.setTotalDays(total);
        record.setUsedDays(used);
        record.setRemainingDays(remaining);
        record.setExpireDate(expireDate);
        record.setStatus(status);
        return record;
    }

    /** 只有一笔且已过期：列表必须显示 0，而不是 1（生产实测场景） */
    @Test
    @DisplayName("已过期批次不计入剩余天数，列表显示 0")
    void expiredBatchIsNotCounted() {
        when(giftRecordMapper.selectList(any(Wrapper.class))).thenReturn(List.of(
                record(1L, 1, 0, 1, LocalDate.now().minusDays(1), 1)));

        GiftRecordVO vo = giftService.listRecords(1, 10, null, null, null, null, null).getRecords().get(0);

        assertEquals(0, vo.getRemainingDays().intValue(), "过期就等于没有，列表不能报 1 天");
        assertEquals(1, vo.getTotalDays().intValue(), "总天数是历史累计，不因过期而改写");
        assertEquals(1, vo.getRecordCount().intValue());
    }

    /** 到期日正好是今天仍然可用：usableRecords 用的是 expire_date >= 今天，边界必须同向 */
    @Test
    @DisplayName("到期日为今天的批次仍计入（边界与下单口径一致）")
    void expiresTodayIsStillCounted() {
        when(giftRecordMapper.selectList(any(Wrapper.class))).thenReturn(List.of(
                record(2L, 3, 0, 3, LocalDate.now(), 1)));

        GiftRecordVO vo = giftService.listRecords(1, 10, null, null, null, null, null).getRecords().get(0);

        assertEquals(3, vo.getRemainingDays().intValue());
    }

    /** 同一门店+广告类型的多笔混合：只累计可用批次，笔数仍按全部记录计 */
    @Test
    @DisplayName("多笔聚合只累计可用批次，笔数保留全部")
    void mixedBatchesCountOnlyUsableOnes() {
        LocalDate today = LocalDate.now();
        when(giftRecordMapper.selectList(any(Wrapper.class))).thenReturn(List.of(
                record(3L, 10, 4, 6, today.plusDays(30), 1),   // 可用
                record(4L, 5, 0, 5, today.minusDays(1), 1),    // 已过期
                record(5L, 8, 8, 0, today.plusDays(60), 2),    // 已用完
                record(6L, 4, 0, 4, today.plusDays(20), 3),    // 标记已过期
                record(7L, 2, 0, 2, today.plusDays(20), 1)));   // 可用

        GiftRecordVO vo = giftService.listRecords(1, 10, null, null, null, null, null).getRecords().get(0);

        assertEquals(8, vo.getRemainingDays().intValue(), "6+2 可用，过期/已用完/已作废都不算");
        assertEquals(29, vo.getTotalDays().intValue());
        assertEquals(5, vo.getRecordCount().intValue());
    }

    /**
     * 到期日为 NULL 的脏数据按不可用处理：下单抵扣走 SQL {@code expire_date >= ?}，
     * NULL 恒为假。列表若把它算进去，就会出现「有余额却抵扣不了」。
     */
    @Test
    @DisplayName("到期日为空按不可用处理，与下单抵扣同口径")
    void nullExpireDateIsNotCounted() {
        when(giftRecordMapper.selectList(any(Wrapper.class))).thenReturn(List.of(
                record(8L, 6, 0, 6, null, 1)));

        GiftRecordVO vo = giftService.listRecords(1, 10, null, null, null, null, null).getRecords().get(0);

        assertEquals(0, vo.getRemainingDays().intValue());
    }
}
