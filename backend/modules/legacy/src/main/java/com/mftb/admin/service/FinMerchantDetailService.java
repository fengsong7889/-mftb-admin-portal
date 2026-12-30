/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.FinDetailQuery;
import com.mftb.admin.dto.FinDetailVO;
import com.mftb.admin.dto.FinMerchantDetailPage;
import com.mftb.admin.dto.FinMerchantDetailSummary;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.FinDetail;
import com.mftb.admin.mapper.FinDetailMapper;
import com.mftb.admin.security.MerchantDataScope;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.security.StoreScopeGuard;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/**
 * 商家 PC 钱包明细：只读当前集团、品牌、币种，不复用平台财务菜单权限。
 * <p>统计卡片与表格必须同口径：过滤条件只由 {@link #filters} 一处生成，分页与汇总各取一份 wrapper，
 * 避免「卡片发一次不带条件的统计请求」造成用户把全量数字误读成筛选结果。
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class FinMerchantDetailService {

    private final FinDetailMapper detailMapper;
    private final StoreScopeGuard storeScopeGuard;

    public FinMerchantDetailPage page(FinDetailQuery query) {
        String groupCode = query.getGroupId() == null ? "" : query.getGroupId().trim();
        String brand = query.getBrand() == null ? "" : query.getBrand().trim();
        if (!StringUtils.hasText(groupCode)) {
            throw new BusinessException(422, "請選擇集團");
        }
        storeScopeGuard.assertGroupAllowed(groupCode);
        // 品牌可空＝「全部」：商家会话收窄到本帐号关联品牌（空关联直接空页，不退化为全可见）；
        // 平台会话不限制品牌。指定品牌时仍走单品牌归属校验，权限口径不放宽。
        MerchantPrincipal principal = MerchantDataScope.current();
        List<String> brandScope = null;
        if (StringUtils.hasText(brand)) {
            MerchantDataScope.assertBrandAllowed(brand);
        } else if (principal != null) {
            if (principal.brands().isEmpty()) {
                return emptyPage();
            }
            brandScope = principal.brands();
        }
        String currencyCode = query.billingCurrency();

        QueryWrapper<FinDetail> pageWrapper = filters(query, groupCode, brand, brandScope, currencyCode);
        pageWrapper.orderByDesc("trade_time").orderByDesc("id");

        long page = PageResult.normalizePage(query.getPage());
        long size = PageResult.normalizeSize(query.getSize());
        Page<FinDetail> result = detailMapper.selectPage(new Page<>(page, size), pageWrapper);
        List<FinDetailVO> records = result.getRecords().stream().map(FinDetailVO::from).toList();

        FinMerchantDetailPage out = new FinMerchantDetailPage();
        out.setRecords(records);
        out.setTotal(result.getTotal());
        out.setSummary(summary(query, groupCode, brand, brandScope, currencyCode));
        return out;
    }

    /** 商家无任何关联品牌时的空页：汇总归零，不伪造数字 */
    private static FinMerchantDetailPage emptyPage() {
        FinMerchantDetailPage out = new FinMerchantDetailPage();
        out.setRecords(List.of());
        out.setTotal(0L);
        FinMerchantDetailSummary summary = new FinMerchantDetailSummary();
        summary.setCount(0L);
        summary.setVirtualIn(BigDecimal.ZERO);
        summary.setVirtualOut(BigDecimal.ZERO);
        out.setSummary(summary);
        return out;
    }

    /**
     * 过滤条件唯一真源：列名为静态常量（非用户输入拼接），取值一律走 wrapper 参数绑定。
     * <p>逻辑删除由 MyBatis-Plus 内置方法自动追加，这里不重复写 deleted 条件。
     */
    private QueryWrapper<FinDetail> filters(FinDetailQuery query, String groupCode, String brand,
                                            List<String> brandScope, String currencyCode) {
        QueryWrapper<FinDetail> wrapper = new QueryWrapper<FinDetail>()
                .eq("group_code", groupCode)
                .eq("currency_code", currencyCode);
        if (StringUtils.hasText(brand)) wrapper.eq("brand", brand);
        else if (brandScope != null) wrapper.in("brand", brandScope);
        if (StringUtils.hasText(query.getStoreId())) wrapper.like("store_code", query.getStoreId());
        if (StringUtils.hasText(query.getStoreName())) wrapper.like("store_name", query.getStoreName());
        if (StringUtils.hasText(query.getChannel())) wrapper.eq("channel", query.getChannel());
        if (StringUtils.hasText(query.getTradeType())) {
            if ("退款".equals(query.getTradeType())) {
                wrapper.eq("trade_type", "消費").gt("virtual_change", BigDecimal.ZERO);
            } else if ("消費".equals(query.getTradeType())) {
                wrapper.eq("trade_type", "消費").le("virtual_change", BigDecimal.ZERO);
            } else {
                wrapper.eq("trade_type", query.getTradeType());
            }
        }
        if (StringUtils.hasText(query.getChangeType())) wrapper.eq("change_type", query.getChangeType());
        if (StringUtils.hasText(query.getDeductMethod())) {
            wrapper.eq("trade_type", "扣款");
            switch (query.getDeductMethod()) {
                case "consume" -> wrapper.notIn("change_type", "充值批次扣款", "賬戶扣款", "账户扣款", "欠款償還");
                case "batch" -> wrapper.eq("change_type", "充值批次扣款");
                case "account" -> wrapper.in("change_type", "賬戶扣款", "账户扣款");
                default -> throw new BusinessException(422, "扣款方式無效");
            }
        }
        if (StringUtils.hasText(query.getBatchNo())) wrapper.like("batch_no", query.getBatchNo());
        if (StringUtils.hasText(query.getFlowNo())) wrapper.like("flow_no", query.getFlowNo());
        if (StringUtils.hasText(query.getDetailId())) wrapper.like("detail_id", query.getDetailId());
        if (query.tradeFromTime() != null) wrapper.ge("trade_time", query.tradeFromTime());
        if (query.tradeToTime() != null) wrapper.lt("trade_time", query.tradeToTime());
        return wrapper;
    }

    /** 当前筛选口径的笔数与入賬／支出合计：一条聚合 SQL 出全部数字，不逐行拉全量。 */
    private FinMerchantDetailSummary summary(FinDetailQuery query, String groupCode, String brand,
                                             List<String> brandScope, String currencyCode) {
        QueryWrapper<FinDetail> wrapper = filters(query, groupCode, brand, brandScope, currencyCode);
        wrapper.select("COUNT(*) AS cnt",
                "COALESCE(SUM(CASE WHEN virtual_change > 0 THEN virtual_change ELSE 0 END), 0) AS amountIn",
                "COALESCE(SUM(CASE WHEN virtual_change < 0 THEN -virtual_change ELSE 0 END), 0) AS amountOut");
        FinMerchantDetailSummary summary = new FinMerchantDetailSummary();
        for (Map<String, Object> row : detailMapper.selectMaps(wrapper)) {
            // H2 回列名大写、MySQL 回小写，别名一律忽略大小写匹配，不读列名 Map 的顺序
            row.forEach((column, value) -> {
                if (!(value instanceof Number number)) return;
                if ("cnt".equalsIgnoreCase(column)) summary.setCount(number.longValue());
                else if ("amountIn".equalsIgnoreCase(column)) summary.setVirtualIn(new BigDecimal(number.toString()));
                else if ("amountOut".equalsIgnoreCase(column)) summary.setVirtualOut(new BigDecimal(number.toString()));
            });
        }
        return summary;
    }
}
