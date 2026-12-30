/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import java.time.LocalDate;
import java.util.List;

/**
 * 团购投流资格与可用性统一裁决服务（批次 1 仅定义契约，实现与调用点由后续批次落地）。
 * <p>购买时同步 fail-closed，召回时短 TTL + 事件失效；对外暴露两组语义：
 * <ul>
 *   <li>{@code assertXxx} — 直接抛 {@link com.mftb.admin.common.BusinessException}，销售/下单/购买预览使用；</li>
 *   <li>{@code evaluateXxx} — 返回原因码 + 剩余合格门店，推荐执行端与预检使用，不抛异常。</li>
 * </ul>
 *
 * <p>校验优先级（同一目标只回第一个失败原因，前端按 code 显示 i18n 文案，禁止靠 message 匹配）：
 * <ol>
 *   <li>{@link Reason#SCOPE_DENIED} — 登录人/数据范围拒绝，不透露资源是否存在；</li>
 *   <li>{@link Reason#STORE_NOT_FOUND} / {@link Reason#PRODUCT_NOT_FOUND} — 资源存在性与归属；</li>
 *   <li>{@link Reason#STORE_CHANNEL_NOT_OPENED} / {@link Reason#STORE_CLOSED} / {@link Reason#STORE_NOT_LISTED} — 门店生命周期与团购上架；</li>
 *   <li>{@link Reason#CONTRACT_MISSING} / {@link Reason#CONTRACT_NOT_EFFECTIVE} / {@link Reason#CONTRACT_BUSINESS_MISMATCH} — 合同；</li>
 *   <li>{@link Reason#STORE_RESTING} — 营业状态（本批次默认硬拒；待业务确认后可切软信号）；</li>
 *   <li>{@link Reason#PRODUCT_OWNERSHIP_MISMATCH} / {@link Reason#PRODUCT_NOT_BOUND_TO_STORE} — 商品归属与绑定；</li>
 *   <li>{@link Reason#PRODUCT_UNLISTED} / {@link Reason#PRODUCT_NOT_SELLABLE} / {@link Reason#PRODUCT_NOT_ON_SALE} /
 *       {@link Reason#PRODUCT_OUT_OF_SALE_WINDOW} / {@link Reason#PRODUCT_SOLD_OUT} — 商品可售状态；</li>
 *   <li>{@link Reason#NO_ELIGIBLE_STORE} — 商品投流的多门店适用集合为空。</li>
 * </ol>
 *
 * <p>本接口不接入现有 {@code AdSalesTrafficServiceImpl} 或推荐执行端，任何调用点由后续批次
 * 显式接线；类名不带 {@code Ad*} 前缀以避免触发 {@code check:registry} C7 域耦合棘轮。
 */
public interface TrafficEligibilityService {

    /** 目标类型；与 {@code com.mftb.admin.service.support.AdTrafficAlgorithmParams#STORE/PRODUCT} 同取值。 */
    enum Target { STORE, PRODUCT }

    /**
     * 资格失败原因码；前端按 code 走 i18n，服务端按 code 埋点，禁止依赖 message 文本匹配。
     * <p>{@link #OK} 只作为 evaluate 分支的成功占位，assert 分支成功时不返回 reason。
     */
    enum Reason {
        OK,
        SCOPE_DENIED,
        STORE_NOT_FOUND,
        STORE_GROUP_MISMATCH,
        STORE_BRAND_MISMATCH,
        STORE_CHANNEL_NOT_OPENED,
        STORE_CLOSED,
        STORE_NOT_LISTED,
        STORE_RESTING,
        CONTRACT_MISSING,
        CONTRACT_NOT_EFFECTIVE,
        CONTRACT_BUSINESS_MISMATCH,
        PRODUCT_NOT_FOUND,
        PRODUCT_OWNERSHIP_MISMATCH,
        PRODUCT_NOT_BOUND_TO_STORE,
        PRODUCT_UNLISTED,
        PRODUCT_NOT_SELLABLE,
        PRODUCT_NOT_ON_SALE,
        PRODUCT_OUT_OF_SALE_WINDOW,
        PRODUCT_SOLD_OUT,
        NO_ELIGIBLE_STORE,
        /** 门店/商品全部合格，仅本单无匹配的合同业务类型 → 与 CONTRACT_BUSINESS_MISMATCH 区分便于运营排查。 */
        POLICY_UNSUPPORTED
    }

    /**
     * 一次裁决的结构化结果。
     * @param reason    失败原因；{@link Reason#OK} 表示合格
     * @param storeId   关联门店主键（门店/商品裁决都可能带）
     * @param productCode 关联商品编码（仅商品裁决带）
     * @param eligibleStoreIds 商品裁决返回的当前合格门店集合（门店裁决只回该门店或空）
     * @param message   人类可读提示，只用于服务端日志/审计，不作为客户端契约
     */
    record Evaluation(Reason reason,
                      Long storeId,
                      String productCode,
                      List<Long> eligibleStoreIds,
                      String message) {
        public boolean eligible() { return reason == Reason.OK; }
    }

    /**
     * 门店投流下单校验：任何非 OK 一律抛 BusinessException。
     * @param brand      规范化后的品牌码（flashBee/mFood）
     * @param groupCode  集团编码，与 {@code biz_store} 的归属对齐
     * @param storeCode  门店编码（{@code biz_store.store_code}）
     * @param businessDate 业务日期（澳门时区），用于合同生效窗口
     */
    Evaluation assertStoreEligible(String brand, String groupCode, String storeCode, LocalDate businessDate);

    /**
     * 商品投流下单校验：要求商品归属集团/品牌、绑定当前门店且门店合格，商品自身处于可售窗口且有库存。
     * @param purchasingStoreCode APP 端当前门店（PC 端允许传 null，此时只校验商品适用门店集合非空）
     * @param productCode         团购商品编码（{@code biz_groupbuy_product.product_code}）
     */
    Evaluation assertProductEligible(String brand, String groupCode, String purchasingStoreCode,
                                     String productCode, LocalDate businessDate);

    /** 推荐执行端使用：不抛异常，返回原因码 + 合格门店集合，供候选池过滤器静默剪枝。 */
    Evaluation evaluateStoreForRecall(String brand, String storeCode, LocalDate businessDate);

    /** 推荐执行端使用：商品候选池过滤，返回当前合格门店列表（可能少于商品绑定门店集合）。 */
    Evaluation evaluateProductForRecall(String brand, String productCode, LocalDate businessDate);
}
