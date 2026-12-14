package com.mftb.admin.constant;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 規則配置 key → 版塊菜單歸屬登記表單測。
 * <p>
 * 與前端 {@code src/constants/ruleConfig.tsx} 的持久化 key 對齊, 防止拆分後歸屬漂移導致越權或寫入被拒。
 */
@DisplayName("RuleConfigKeyRegistry: 規則版塊歸屬")
class RuleConfigKeyRegistryTest {

    @Test
    @DisplayName("廣告銷售規則 key 歸屬 rule-ad-sales")
    void adSalesKeys() {
        assertEquals(RuleConfigKeyRegistry.MENU_AD_SALES, RuleConfigKeyRegistry.resolveOwnerMenu("ad_click_cart_lock_seconds"));
        assertEquals(RuleConfigKeyRegistry.MENU_AD_SALES, RuleConfigKeyRegistry.resolveOwnerMenu("payment_mode_revival"));
        assertEquals(RuleConfigKeyRegistry.MENU_AD_SALES, RuleConfigKeyRegistry.resolveOwnerMenu("payment_mode_traffic_ad"));
    }

    @Test
    @DisplayName("時段配置 key 歸屬 rule-meal-slot（未登記會讓規則中心讀寫落到兜底鑒權上）")
    void mealSlotKeys() {
        assertEquals(RuleConfigKeyRegistry.MENU_MEAL_SLOT, RuleConfigKeyRegistry.resolveOwnerMenu("meal_slot_breakfast_range"));
        assertEquals(RuleConfigKeyRegistry.MENU_MEAL_SLOT, RuleConfigKeyRegistry.resolveOwnerMenu("meal_slot_supper_range"));
        assertNull(RuleConfigKeyRegistry.resolveOwnerMenu("meal_slot_unknown_range"));
    }

    @Test
    @DisplayName("贈送管理規則 key 歸屬 rule-gift")
    void giftKeys() {
        assertEquals(RuleConfigKeyRegistry.MENU_GIFT, RuleConfigKeyRegistry.resolveOwnerMenu("gift_expire_remind_days"));
        assertEquals(RuleConfigKeyRegistry.MENU_GIFT, RuleConfigKeyRegistry.resolveOwnerMenu("gift_expire_remind_frequency"));
        assertEquals(RuleConfigKeyRegistry.MENU_GIFT, RuleConfigKeyRegistry.resolveOwnerMenu("gift_limit_new_store"));
        assertEquals(RuleConfigKeyRegistry.MENU_GIFT, RuleConfigKeyRegistry.resolveOwnerMenu("gift_approval_revival"));
    }

    @Test
    @DisplayName("系統安全 / 算法配置 key 各歸其位")
    void securityAndAlgorithm() {
        assertEquals(RuleConfigKeyRegistry.MENU_SECURITY, RuleConfigKeyRegistry.resolveOwnerMenu("session_idle_timeout_ms"));
        assertEquals(RuleConfigKeyRegistry.MENU_ALGORITHM, RuleConfigKeyRegistry.resolveOwnerMenu("organic_traffic_show_dimension_weight"));
        // 折疊態與開關同屬算法配置版塊: 頁面渲染時一併讀, 不登記就會落到 rule-config 兜底讓普通用戶 403
        assertEquals(RuleConfigKeyRegistry.MENU_ALGORITHM, RuleConfigKeyRegistry.resolveOwnerMenu("organic_traffic_weight_collapsed"));
    }

    /**
     * AI 通道账号白名单归 AI 治理菜单，不归规则中心。
     * <p>钉住这个归属的原因：LlmChannelRouter 运行时按它做准入，若把它留在 rule-algorithm，
     * 内置超管（工号账号无 rule-algorithm 授权）会 GET/PUT 皆 403 —— 配置能生效但没人能改，
     * 等于“不可运维的黑盒开关”。改到 ai-operation-auth（超管持有 view/edit）后才闭环。
     */
    @Test
    @DisplayName("AI 通道賬號白名單歸 AI 治理菜單（可被超管讀寫）")
    void aiChannelWhitelistBelongsToAiGovernance() {
        assertEquals(RuleConfigKeyRegistry.MENU_AI_GOVERNANCE,
                RuleConfigKeyRegistry.resolveOwnerMenu("ai_model_qw_accounts"));
        assertEquals(RuleConfigKeyRegistry.MENU_AI_GOVERNANCE,
                RuleConfigKeyRegistry.resolveOwnerMenu("ai_model_ds_accounts"));
    }

    @Test
    @DisplayName("未知 key 不歸屬任何版塊")
    void unknownKeys() {
        assertNull(RuleConfigKeyRegistry.resolveOwnerMenu("organic_traffic_weight_something_else"));
        assertNull(RuleConfigKeyRegistry.resolveOwnerMenu("product_version"));
        assertNull(RuleConfigKeyRegistry.resolveOwnerMenu(null));
        assertNull(RuleConfigKeyRegistry.resolveOwnerMenu("  "));
    }

    @Test
    @DisplayName("廣告銷售/算法配置版塊只讀回退到消費方菜單, 其它版塊無回退")
    void runtimeReaderMenu() {
        assertEquals("ad-sales", RuleConfigKeyRegistry.resolveRuntimeReaderMenu(RuleConfigKeyRegistry.MENU_AD_SALES));
        // 算法庫用戶必須能讀顯示開關, 否則「已關閉」對他們永遠不生效(fail-open)
        assertEquals("promotion-algorithm",
                RuleConfigKeyRegistry.resolveRuntimeReaderMenu(RuleConfigKeyRegistry.MENU_ALGORITHM));
        assertNull(RuleConfigKeyRegistry.resolveRuntimeReaderMenu(RuleConfigKeyRegistry.MENU_GIFT));
        assertNull(RuleConfigKeyRegistry.resolveRuntimeReaderMenu(RuleConfigKeyRegistry.MENU_SECURITY));
        assertNull(RuleConfigKeyRegistry.resolveRuntimeReaderMenu(null));
        // 回退以歸屬菜單為鍵, 不認識未知菜單
        assertNull(RuleConfigKeyRegistry.resolveRuntimeReaderMenu("unknown-menu"));
    }

    @Test
    @DisplayName("支付方式編輯器 4 個互斥布爾 key 為本地专用, 不落庫")
    void localOnlyPaymentBooleans() {
        assertTrue(RuleConfigKeyRegistry.isLocalOnly("payment_revival_promo_only"));
        assertTrue(RuleConfigKeyRegistry.isLocalOnly("payment_traffic_ad_switchable"));
        assertTrue(RuleConfigKeyRegistry.isLocalOnly("payment_golden_signboard_mixed"));
        // 聚合 key 与其它持久化 key 不应被误判为本地专用
        assertFalse(RuleConfigKeyRegistry.isLocalOnly("payment_mode_revival"));
        assertFalse(RuleConfigKeyRegistry.isLocalOnly("payment_traffic_gift_day_value"));
    }
}
