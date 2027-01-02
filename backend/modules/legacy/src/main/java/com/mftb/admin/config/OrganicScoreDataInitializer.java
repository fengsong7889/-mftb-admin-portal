package com.mftb.admin.config;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.dao.DataAccessException;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.util.StreamUtils;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * 自然流量评分配置初始化器: 启动时幂等创建评分维度/规则表并写入种子数据
 * <p>
 * 执行顺序：
 * 1. 幂等添加新数据库列（ALTER TABLE ... ADD COLUMN IF NOT EXISTS）
 * 2. 仅在检测到旧格式残留数据时执行迁移脚本（51_organic_score_code_normalization.sql）；
 *    该脚本会删除旧编码规则，对已是新格式的数据重复执行会把用户修改过的启停状态/分值重置为默认值
 * 3. 执行种子脚本（23_organic_score.sql）INSERT IGNORE 插入新格式数据
 * 4. 执行清理脚本（52_cleanup_tmp_organic_rules.sql）清理临时编码
 * <p>
 * <b>新增列注意事项</b>：{@link #NEW_COLUMNS} 的补列步骤被 {@code organic:columns-v1} 版本门控，
 * 生产已记为成功后再往该表追加条目<b>不会</b>重新执行（历史事故：multiplier_tiers 等三列漏建导致
 * 规则列表查询 500）。本表关键结构已登记到
 * {@link com.mftb.admin.config.migration.LegacyCoreContracts#organicScoreRuleContract()} 每次启动自愈，
 * 后续给 {@code biz_organic_score_rule} 加列必须同步登记契约（并递增契约列清单）。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class OrganicScoreDataInitializer implements CommandLineRunner {

    private static final String INIT_SCRIPT = "23_organic_score.sql";
    private static final String MIGRATION_SCRIPT = "51_organic_score_code_normalization.sql";
    private static final String RENAME_SCRIPT = "53_rename_sto_to_stb_plt.sql";
    private static final String CLEANUP_SCRIPT = "52_cleanup_tmp_organic_rules.sql";
    private static final String COM02_PREREQ_SCRIPT = "187_com02_prerequisites.sql";

    /** COM_10 內置計分項舊名稱：僅仍為該值的行才更名，管理員自定義過的名稱不動 */
    static final String COM10_LEGACY_NAME = "購買廣告-金字招牌";
    /** COM_10 計分項新名稱：與前端 organicTrafficConfig 展示口徑一致 */
    static final String COM10_NEW_NAME = "金字招牌(廣告)";
    /** COM_10 內置名稱二次收斂：僅仍為上一版內置名的行才更名，管理員自定義過的名稱不動 */
    static final String COM10_V2_LEGACY_NAME = "金字招牌(廣告)";
    static final String COM10_V2_NEW_NAME = "金字招牌";

    /** COM_04 內置計分項舊名稱：僅仍為該值的行才更名，管理員自定義過的名稱不動 */
    static final String COM04_LEGACY_NAME = "新客立減";
    /** COM_04 計分項新名稱：與前端 organicTrafficConfig 展示口徑一致 */
    static final String COM04_NEW_NAME = "門店新客券";
    /** COM_04 舊內置說明：僅仍為該值的行才同步，管理員自定義過的說明不動 */
    static final String COM04_LEGACY_DESCRIPTION = "商家參與新客立減活動加分";
    /** COM_04 新內置說明：把說明中的舊名稱一併改掉，避免名稱與說明口徑不一致 */
    static final String COM04_NEW_DESCRIPTION = "商家參與門店新客券活動加分";

    /** COM_06 舊名稱：種子帶「-按金額」後綴，早期界面保底顯示不帶後綴的名稱，兩種都收斂 */
    static final List<String> COM06_LEGACY_NAMES = List.of("會員紅包-按金額", "會員紅包");
    /** COM_06 計分項新名稱 */
    static final String COM06_NEW_NAME = "平台會員紅包";
    /** COM_06 舊內置說明：僅仍為該值的行才同步 */
    static final String COM06_LEGACY_DESCRIPTION = "商家設置會員紅包加分";
    /** COM_06 新內置說明 */
    static final String COM06_NEW_DESCRIPTION = "商家設置平台會員紅包加分";

    /** COM_07 舊名稱：種子帶「-按金額」後綴，早期界面保底顯示不帶後綴的名稱，兩種都收斂 */
    static final List<String> COM07_LEGACY_NAMES = List.of("閃蜂官方神券-按金額", "閃蜂官方神券");
    /** COM_07 計分項新名稱 */
    static final String COM07_NEW_NAME = "平台官方神券";
    /** COM_07 舊內置說明：僅仍為該值的行才同步 */
    static final String COM07_LEGACY_DESCRIPTION = "商家設置閃蜂官方神券加分";
    /** COM_07 新內置說明 */
    static final String COM07_NEW_DESCRIPTION = "商家設置平台官方神券加分";

    /** 已下架的內置計分項：前端已用 RETIRED_ORGANIC_RULE_IDS 過濾展示，此處收斂庫內殘留行，讓看庫/對賬與界面口徑一致 */
    static final List<String> RETIRED_RULE_CODES = List.of("COM_09", "STB_04");

    /** STB_02 conditionItems 中「休息打烊」槽位索引（與前端 BUSINESS_STATE_ITEMS 順序對齊） */
    static final int STB02_CLOSED_INDEX = 3;
    /** 系統過濾檔標記：該檔不計分而是不參與召回，避免消費方誤讀為「打烊扣 N 分」 */
    static final String FILTERED_CONDITION = "filtered";
    /** STB_02 舊內置評分說明的特徵片段：僅仍含該片段才同步新文案，管理員自定義過的不覆蓋 */
    static final String STB02_LEGACY_DESC_MARKER = "四檔狀態分別配置得分";
    /** STB_02 新評分說明：與前端展示口徑一致 */
    static final String STB02_NEW_DESCRIPTION =
            "營業中滿分；休息一會與爆單暫停（2小時自動恢復）按檔降權；休息打烊由系統直接過濾，不加載到瀑布流也不計分";

    /** STB_05 新名稱：原「出餐速度」改為按準時率梯度計分 */
    static final String STB05_NEW_NAME = "出餐準時率";
    /** STB_05 新評分說明：與前端展示口徑一致 */
    static final String STB05_NEW_DESCRIPTION =
            "統計過去N天（不含當天）出餐準時率，按準時率梯度計分：按率從高到低匹配，命中一檔即停、分數不累加，低於最低檔不得分";
    /** 準時率檔位的 condition 標記（與前端 ONTIME_RATE_CONDITION 一致） */
    static final String ONTIME_RATE_CONDITION = "ontime_rate";
    /** STB_05 默認準時率梯度下界（%）與分值，兩數組一一對應，與前端 DEFAULT_ONTIME_RATE_BANDS 一致 */
    static final int[] STB05_DEFAULT_RATES = { 100, 95, 90, 80, 70 };
    static final int[] STB05_DEFAULT_SCORES = { 60, 50, 40, 25, 10 };

    /** STB_06 旧名称：仅用于回滚说明与测试数据，迁移整行覆写（旧口径无需要保留的历史数据） */
    static final String STB06_LEGACY_NAME = "拒絕接單";
    /** STB_06 新名称：与前端 organicTrafficConfig 展示口径一致 */
    static final String STB06_NEW_NAME = "自動接單";
    /** STB_06 新评分说明：与前端展示口径一致 */
    static final String STB06_NEW_DESCRIPTION =
            "商家在店端開啟自動接單即得固定加分，未開啟不加分；不再按拒絕單量計罰";
    /** STB_06 默认固定加分：与前端 AUTO_ACCEPT_DEFAULT_SCORE 一致 */
    static final int STB06_DEFAULT_SCORE = 50;
    /** 计分方式存储编码：1=规则加分，与前端 ScoreMode.RULE_BONUS 一致（旧 STB_06 为 3=规则减分） */
    static final int MODE_RULE_BONUS = 1;
    /** 计分方式存储编码：6=条件计分，与前端 ScoreMode.CONDITIONAL 一致 */
    static final int MODE_CONDITIONAL = 6;

    /**
     * STB_03 旧内置名称与说明（= 23_organic_score.sql 种子值）：仅仍为该值的行才收敛，
     * 管理员自定义过的文案不覆盖。
     */
    static final String STB03_LEGACY_NAME = "評價得分";
    static final String STB03_LEGACY_DESCRIPTION = "統計天數內顧客評價星級計分，支持固定加扣分或動態倍率";
    /** STB_03 新名称与评分说明：分数改由业务系统实时传入，本项只配档位，因此文案不能再写「统计天数内」 */
    static final String STB03_NEW_NAME = "店鋪綜合分";
    static final String STB03_NEW_DESCRIPTION =
            "店鋪綜合分由業務系統實時傳遞，以最新傳入值比對梯度檔位固定加分：分數越高加分越多，命中一檔即停、分數不累加，低於最低檔不加分";
    /** 店铺综合分档位标记（与前端 STAR_TIER_CONDITION 一致）：star=分数下界，1 星 = 1 分且支持半星 */
    static final String STAR_TIER_CONDITION = "star_tier";
    /** STB_03 默认星级梯度下界与分值，两数组一一对应，与前端 DEFAULT_STAR_TIER_BANDS 一致 */
    static final double[] STB03_DEFAULT_STARS = { 5, 4.5, 4, 3.5, 3 };
    static final int[] STB03_DEFAULT_SCORES = { 50, 40, 30, 15, 5 };

    /**
     * STB_05 旧评分说明的两个合法内置值：种子原文与 organic:stb05-ontime-rate-v1 写回的文案。
     * 本步只改「统计窗口由谁定」的口径，因此仍只在这两个内置值上收敛，管理员自定义的不顶。
     */
    static final List<String> STB05_LEGACY_DESCRIPTIONS = List.of(
            "統計過去N天（不含當天）出餐均值，當天出餐時間超過均值即扣分",
            STB05_NEW_DESCRIPTION);
    /** STB_05 新评分说明：统计窗口改由业务系统定时任务决定，本页不再配置统计天数 */
    static final String STB05_TIMED_DESCRIPTION =
            "出餐準時率由業務系統定時任務計算後傳遞（非實時傳數），本項只配置檔位與分值：按準時率從高到低匹配，命中一檔即停、分數不累加，低於最低檔不得分";

    /** STB_08 旧内置名称与说明（= 23 种子值）：仅仍为该值的行才收敛 */
    static final String STB08_LEGACY_NAME = "取消訂單";
    static final String STB08_LEGACY_DESCRIPTION = "統計天數內（含當天），每取消一單固定扣分，即時生效";
    /** STB_08 新名称与说明：由按次计罚扣分翻转为取消率梯度加分 */
    static final String STB08_NEW_NAME = "訂單取消率";
    static final String STB08_NEW_DESCRIPTION =
            "統計期內外賣單的取消率（自取單不納入，用戶取消與商家取消均計入），單量達門檻才納入，按取消率梯度加分：取消率越低加分越多，命中一檔即停、不累加，高於最高檔不加分";
    /** 取消率档位标记（与前端 CANCEL_RATE_CONDITION 一致）：rate=取消率上界（%）、score=该档固定加分 */
    static final String CANCEL_RATE_CONDITION = "cancel_rate_max";
    /** 样本量门槛标记（与前端 CANCEL_SAMPLE_CONDITION 一致）：minOrders=统计期内纳入计算的最低单量 */
    static final String CANCEL_SAMPLE_CONDITION = "cancel_min_orders";
    /** STB_08 默认统计天数与纳入单量门槛，与前端 statDays 默认 30 / DEFAULT_CANCEL_MIN_ORDERS 一致 */
    static final int STB08_DEFAULT_STAT_DAYS = 30;
    static final int STB08_DEFAULT_MIN_ORDERS = 30;
    /** STB_08 默认取消率上界（%）与分值，两数组一一对应，与前端 DEFAULT_CANCEL_RATE_BANDS 一致 */
    static final int[] STB08_DEFAULT_RATES = { 1, 3, 5 };
    static final int[] STB08_DEFAULT_SCORES = { 30, 20, 10 };

    /** STB_ACT 旧内置评分说明：种子原文与早期界面写回的「暂以算法库对接」文案，两个都收敛 */
    static final List<String> STB_ACT_LEGACY_DESCRIPTIONS = List.of(
            "店鋪報名參與系統活動即得固定加分；按活動ID配置，系統自動獲取活動名稱與狀態，每個活動獨立計分",
            "店鋪報名參與活動即得固定加分；暫以算法庫算法ID配置驗證（後續對接系統活動），系統自動獲取名稱與狀態，每個獨立計分");
    /** STB_ACT 新评分说明：补上「只有正常进行中的活动才计分」的业务口径 */
    static final String STB_ACT_NEW_DESCRIPTION =
            "活動資料由業務系統同步，僅正常進行中的活動計分；已過期、失效或未開始的活動不加分。店鋪報名進行中的活動即得固定加分，多個活動獨立計分、可累加";

    /** 流量均衡：PLT_03 合并后的内置名称（统一商家扶持与订单过热调控） */
    static final String TRAFFIC_BALANCE_NAME = "流量均衡";
    /** 流量均衡：合并后的内置评分说明，写清统计口径与非负加分边界 */
    static final String TRAFFIC_BALANCE_DESCRIPTION =
            "統一商家扶持與訂單過熱調控：按滾動過去 N 天的外賣/自取訂單量梯度非負加分，訂單量越高加分越少；已取消訂單不納入，退款是否計入可配。本頁僅配檔位，算分由業務系統消費 traffic_balance_config";
    /** 计分方式存储编码：5=梯度计分，与前端 ScoreMode.TIERED 一致 */
    static final int MODE_TIERED = 5;
    /** 流量均衡默认统计天数与更新间隔（分钟），与前端 DEFAULT_TRAFFIC_BALANCE_CONFIG 一致 */
    static final int TRAFFIC_BALANCE_DEFAULT_STAT_DAYS = 7;
    static final int TRAFFIC_BALANCE_DEFAULT_REFRESH_MINUTES = 60;
    /** 流量均衡默认梯度分值（订单量门槛留空由运营按新口径校准），与前端建议档位一致 */
    static final int[] TRAFFIC_BALANCE_DEFAULT_SCORES = { 80, 60, 50, 30 };
    /**
     * 流量均衡：退款訂單固定不計入後的內置說明。
     * <p>僅仍為上一版內置說明（{@link #TRAFFIC_BALANCE_DESCRIPTION}）的行才收斂，管理員自定義過的說明不頂。
     */
    static final String TRAFFIC_BALANCE_REFUND_EXCLUDED_DESCRIPTION =
            "統一商家扶持與訂單過熱調控：按滾動過去 N 天的外賣/自取訂單量梯度非負加分，訂單量越高加分越少；已取消訂單與退款訂單均不納入。本頁僅配檔位，算分由業務系統消費 traffic_balance_config";

    /** STB_07 旧内置名称（= 23 种子值）：仅仍为该值的行才收敛，管理员自定义过的不顶 */
    static final String STB07_LEGACY_NAME = "出餐超時";
    /** STB_07 旧内置评分说明（= 23 种子值） */
    static final String STB07_LEGACY_DESCRIPTION = "統計天數內（不含當天），每超時一單固定扣分，即時生效";
    /** STB_07 新名称：计分主体由「罚超时」翻转为「按出餐时长给固定加分」 */
    static final String STB07_NEW_NAME = "出餐時長";
    /** STB_07 新评分说明：与前端 organicTrafficConfig 展示口径一致 */
    static final String STB07_NEW_DESCRIPTION = "開啟自動校正後按出餐時長計分，命中即得固定加分，不累加";
    /** STB_07 默认固定加分：与前端 MEAL_TIME_DEFAULT_SCORE 一致 */
    static final int STB07_DEFAULT_SCORE = 50;
    /**
     * STB_07「開啟自動校正」的存储值：沿用既有 prerequisites 列（与 COM_02 减免运费同先例），
     * 非空视为开启。值必须与前端 MEAL_TIME_AUTO_CORRECT_PREREQUISITE 一致，否则迁移播种的行在界面会被读成未开启。
     */
    static final String STB07_AUTO_CORRECT_PREREQUISITE = "開啟自動校正";

    /**
     * STB_07「快速出餐固定加分」默认第二档 JSON（已在 LegacyCoreContracts 登记 meal_time_quick_band 新列）：
     * {maxMinutes=15, score=20} 与前端 DEFAULT_MEAL_TIME_QUICK_BAND 逐字一致；旧行迁移时仅当列 IS NULL
     * 才预填，避免顶掉运营已保存的值。参考 SQL: sql/427_organic_stb07_meal_time_quick_band.sql
     */
    static final String STB07_MEAL_TIME_QUICK_BAND_DEFAULT = "{\"maxMinutes\":15,\"score\":20}";

    /**
     * STB_02「營業狀態」下架编码：前端 2026-01 已从默认计分项移除并登记进 RETIRED_ORGANIC_RULE_IDS（读取侧过滤），
     * 但 23 種子仍会写入该行；同样用独立新键逐一下架（不能复用旧键），保留历史可回滚。号位不回收，
     * 历史快照与商家权重分旧行仍按该编码对账；参考 SQL: sql/426_organic_retire_stb02.sql
     */
    static final String RETIRED_STB02_RULE_CODE = "STB_02";

    /** STB_09「超時接單」下架編碼：現有 organic:retire-rules-v1 只覆蓋 COM_09/STB_04 且生產已記成功，故用獨立新鍵收斂。
     * 该编码后来被「活動加分」收编使用（organic:rename-stb-code-numeric-v1 先把本残留行改挂 STB_09_RETIRED 让位），
     * 因此本步必须继续跑在新库的收编步骤之前，不能删。*/
    static final String RETIRED_STB09_RULE_CODE = "STB_09";

    /**
     * 平台维度「配送範圍」（PLT_02A）下架编码：前端已从默认计分项移除并登记进 RETIRED_ORGANIC_RULE_IDS，
     * 但 23 種子仍会写入该行，看库/对账与界面口径不一致；同样用独立新键逐一下架（不能复用已记成功的旧键）。
     * 号位不回收：历史订单与快照仍按该编码对账，物理删除会断掉可追溯性，因此只逻辑删除。
     */
    static final String RETIRED_PLT02A_RULE_CODE = "PLT_02A";

    /**
     * 主營時段加分（STB_01）分時段化的目标编码：本项由「单一固定分」改为早餐/午餐/下午茶/晚餐/宵夜
     * 各自配分，当前时段由业务系统传入、命中一檔即停不累加。
     * 迁移把该行原有 score 写进午餐一档（与历史语义一致：处于主营时段即得此分），其余四档不预填，
     * 并把 score 置 0——保留固定分会让外部计分引擎把固定分与时段分重复累加。
     */
    static final String MAIN_TIME_SLOT_RULE_CODE = "STB_01";
    /** 默认预填的时段档：与前端 organicTrafficConfig MAIN_TIME_SLOT_DEFAULT_PERIOD 逐字一致 */
    static final String MAIN_TIME_SLOT_DEFAULT_PERIOD = "lunch";
    static final String MAIN_TIME_SLOT_DEFAULT_PERIOD_NAME = "午餐";

    /**
     * 新增内置计分项 STB_LABEL（店鋪維度）：独家/品牌/连锁/金牌四选一，按门店当前标签命中一档即停。
     * 名称与说明与前端 organicTrafficConfig 模板逐字一致（存繁中，与全库文案口径一致），避免看库与界面两套口径。
     * 本编码只是补种时用的初始编码，启动末期由 organic:rename-stb-code-numeric-v1 收编为 STB_04（见 {@link #STORE_LABEL_TARGET_CODE}）。
     */
    static final String STB_LABEL_RULE_CODE = "STB_LABEL";
    static final String STB_LABEL_NAME = "門店標籤";
    static final String STB_LABEL_DESCRIPTION =
            "門店標籤由門店資料手動指定，獨家／品牌／連鎖／金牌四選一；按當前標籤命中對應分值，命中一檔即停、不累加，未配置該標籤不加分";
    /**
     * 新增内置计分项 COM_SLOT「時段推薦」（商業維度）：商家购买时段推荐即得一次固定加分。
     * 编码用语义后缀而非 COM_11：后端自动编号只取现有行最大序号 +1，商业维度没有空号位可占，
     * 数字编码会与运营自建计分项撞车。店鋪維度的 STB_04/STB_09 是已下架项让出的空号位，
     * 因此那两项可以收编为数字编码（见 organic:rename-stb-code-numeric-v1）。
     */
    static final String COM_SLOT_RULE_CODE = "COM_SLOT";
    static final String COM_SLOT_NAME = "時段推薦";
    static final String COM_SLOT_DESCRIPTION =
            "商家購買時段推薦，投放期內即得固定加分，不區分購買時段數量、不累加；未購買或已過期不加分";
    /** 时段推荐的计分前提标记：与 COM_02「報名減免運費」同先例，住 prerequisites 列供计分侧识读 */
    static final String COM_SLOT_PREREQUISITE = "購買時段推薦";
    /** 时段推荐默认固定加分：与前端 TIME_SLOT_AD_DEFAULT_SCORE 一致 */
    static final int COM_SLOT_DEFAULT_SCORE = 50;
    /**
     * 排序号：STB_LABEL 顶替已下架 STB_04（店鋪標籤-金牌）的 2 号位（同为身份标签、同行位置；残留行 deleted=1，
     * 但 rule_code 上有唯一键，因此编码收编时先把残留行改挂 *_RETIRED 让位），
     * COM_SLOT 接在金字招牌（9）之后；列表按 dimension + sort_order 排序，与前端模板顺序对齐。
     */
    static final int STB_LABEL_SORT_ORDER = 2;
    static final int COM_SLOT_SORT_ORDER = 10;

    /**
     * 店鋪維度两个内置计分项的语义编码收编为数字编码：STB_LABEL → STB_04、STB_ACT → STB_09。
     * 语义后缀是初建时的权宜（怕数字序号与运营自建项撞号），但店鋪維度其余 8 项都是 STB_01~STB_08，
     * 界面与看库都要多记一套编码；收编后撞号由 generateNextRuleCode 取现有行最大序号 +1 自然避开（内置行是未删除行，会被计入）。
     */
    static final String LEGACY_STB_LABEL_CODE = "STB_LABEL";
    static final String LEGACY_STB_ACT_CODE = "STB_ACT";
    /** 門店標籤收编後的目標編碼：頂替已下架 STB_04（店鋪標籤-金牌）的號位，同為身份標籤 */
    static final String STORE_LABEL_TARGET_CODE = "STB_04";
    /** 活動加分收编後的目標編碼：順延在 STB_08 訂單取消率之後（原 STB_09 超時接單已下架讓位） */
    static final String STORE_ACTIVITY_TARGET_CODE = "STB_09";
    /** 讓位用的歷史殘留後綴：已下架行只改編碼讓出號位，內容與 deleted 標記原封不動 */
    static final String RETIRED_CODE_SUFFIX = "_RETIRED";
    /** 维度存储编码（1=商業 2=店鋪 4=平台，与前端 ScoreDimension 一致） */
    static final int DIMENSION_COMMERCIAL = 1;
    static final int DIMENSION_STORE = 2;
    static final int DIMENSION_PLATFORM = 4;

    /**
     * 平台維度新增内置项 PLT_PRICE「全澳格價」：商家外賣價格與全澳同類商家比價後的檔位（至低／持平），
     * 当前档位由业务系统传入，命中一檔即停不累加。编码用语义后缀而非 PLT_05：后端自动编号只取现有行
     * 最大序号 +1，平台維度数字号位可能撞上运营自建项（同 COM_SLOT 先例）。
     */
    static final String PLT_PRICE_RULE_CODE = "PLT_PRICE";
    static final String PLT_PRICE_NAME = "全澳格價";
    static final String PLT_PRICE_DESCRIPTION =
            "商家外賣價格與全澳同類商家比價，當前檔位命中已配置的至低／持平即得該檔加分，命中一檔即停不累加；未配置的檔位不加分";
    /** 排序号：接在流量均衡（PLT_03=5）之后；列表按 dimension + sort_order 排序，与前端模板顺序对齐 */
    static final int PLT_PRICE_SORT_ORDER = 6;
    /** 全澳格價收编後的數字編碼（02 號位：配送範圍 PLT_02A 已下架、舊 PLT_02 已被 51 腳本刪除） */
    static final String PLT_PRICE_NUMERIC_RULE_CODE = "PLT_02";

    /**
     * 商業維度新增内置计分项 COM_POPULAR「人氣商家」：按商家當前生效訂單所持皮膚的
     * 「展示模式（小圖／大圖）× 皮膚等級（經典／精選／旗艦／至尊）」計分，同時持有多套只取最高一檔、不累加。
     * 編碼用語義後綴而非 COM_11/COM_12：後端自動編號只取現有行最大序號 +1，數字編碼會與運營自建計分項撞車
     * （同 COM_SLOT / PLT_PRICE 先例）；COM_08、COM_11 兩個號位已被 51 腳本刪除。
     */
    static final String COM_POPULAR_RULE_CODE = "COM_POPULAR";
    static final String COM_POPULAR_NAME = "人氣商家";
    static final String COM_POPULAR_DESCRIPTION =
            "商家購買人氣商家皮膚後，按當前生效訂單所持皮膚的展示模式（小圖／大圖）與等級（經典／精選／旗艦／至尊）計分，同時持有多套時只取得分最高的一檔、不累加；未配置的格子不計分";
    /** 排序號：接在時段推薦（COM_SLOT=10）之後 */
    static final int COM_POPULAR_SORT_ORDER = 11;

    /** condition_items JSON 读写用；不注入容器 bean，避免迁移依赖全局 Jackson 配置 */
    private static final ObjectMapper CONDITION_JSON = new ObjectMapper();

    /** 需要幂等添加的列：列名 → DDL 定义 */
    private static final Map<String, String> NEW_COLUMNS = new LinkedHashMap<>();
    static {
        NEW_COLUMNS.put("prerequisites",       "VARCHAR(500) DEFAULT NULL COMMENT '前提條件'");
        NEW_COLUMNS.put("stat_days_total",     "INT DEFAULT NULL COMMENT '歷史基線天數'");
        NEW_COLUMNS.put("stat_days_recent",    "INT DEFAULT NULL COMMENT '近期對比天數'");
        NEW_COLUMNS.put("time_range_scores",   "JSON DEFAULT NULL COMMENT '分時段配送範圍分數 JSON'");
        NEW_COLUMNS.put("condition_items",     "JSON DEFAULT NULL COMMENT '條件計分項 JSON'");
        NEW_COLUMNS.put("calc_interval_hours", "DECIMAL(5,2) DEFAULT NULL COMMENT '定時監控間隔小時數'");
        NEW_COLUMNS.put("peak_time_ranges",    "JSON DEFAULT NULL COMMENT '高峰時段定義 JSON'");
        NEW_COLUMNS.put("deduction_per_order", "INT DEFAULT NULL COMMENT '每單固定扣分'");
        NEW_COLUMNS.put("decay_coefficient",   "DECIMAL(10,4) DEFAULT NULL COMMENT '衰減係數'");
        NEW_COLUMNS.put("blocked_merchants",   "JSON DEFAULT NULL COMMENT '屏蔽商家列表 JSON'");
        NEW_COLUMNS.put("activity_items",      "JSON DEFAULT NULL COMMENT '活動加分配置 JSON'");
    }

    private final JdbcTemplate jdbcTemplate;
    private final SchemaVersionTracker versionTracker;

    @Override
    public void run(String... args) {
        // 各步骤按版本执行, 重启时已执行的直接跳过 (启动提速)
        // Step 1: 幂等添加新列 (一次性, 版本化)
        versionTracker.applyOnce("organic:columns-v1", this::migrateColumns);

        // Step 2: 仅在存在旧格式残留时执行迁移脚本（清理旧数据 + 更新已有规则字段）
        // 51 脚本会删除 STB_02~09 / PLT_03 / PLT_04 等编码后由种子重建为默认值，
        // 若对已完成迁移的库重复执行，会覆盖管理员配置的启停状态与分值，因此必须按需执行;
        // 无残留时直接标记完成, 后续重启不再检测也不再执行 (避免误覆盖管理员配置)
        try {
            versionTracker.applyOnce("organic:migrate-51-v1", () -> {
                if (hasLegacyOrganicRules()) {
                    runSqlScript(MIGRATION_SCRIPT);
                    log.info("检测到旧格式自然流量规则数据，已执行编码规范化迁移");
                }
            });
        } catch (Exception e) {
            log.error("自然流量评分编码规范化迁移失败：{}", e.getMessage(), e);
        }

        // Step 3: 执行重命名脚本（STO_ → STB_/PLT_ 前缀规范化）
        try {
            versionTracker.applyOnce("organic:rename-53-v1", () -> runSqlScript(RENAME_SCRIPT));
        } catch (Exception e) {
            log.error("自然流量评分编码重命名失败：{}", e.getMessage(), e);
        }

        // Step 4: 执行种子脚本（INSERT IGNORE 插入新格式数据）
        try {
            versionTracker.applyOnce("organic:seed-23-v1", () -> runSqlScript(INIT_SCRIPT));
        } catch (Exception e) {
            log.error("自然流量评分配置初始化失败：{}", e.getMessage(), e);
        }

        // Step 5: 清理临时编码 (一次性, 版本化)
        try {
            versionTracker.applyOnce("organic:cleanup-52-v1", () -> runSqlScript(CLEANUP_SCRIPT));
        } catch (Exception e) {
            log.error("自然流量评分临时编码清理失败：{}", e.getMessage(), e);
        }
        
        // Step 6: COM_02 减免运费增加前置条件 + 限定固定加分 (一次性, 版本化)
        try {
            versionTracker.applyOnce("organic:com02-prereq-v1", () -> {
                runSqlScript(COM02_PREREQ_SCRIPT);
                log.info("已更新 COM_02 减免运费前置条件为「報名減免運費」");
            });
        } catch (Exception e) {
            log.error("COM_02 减免运费前置条件迁移失败：{}", e.getMessage(), e);
        }

        // Step 7: COM_10 計分項更名為「金字招牌(廣告)」 (一次性, 版本化, 帶後置校驗)
        // 前端一直用保底覆蓋展示新名稱, 但庫裡仍是 23 種子腳本的舊內置名, 看庫/對賬口徑不一致;
        // 歷史種子腳本不得修改, 故單獨登記版本鍵做一次性收斂。參考 SQL: sql/232_organic_com10_rename.sql
        try {
            versionTracker.applyOnce("organic:com10-rename-v1", this::renameCom10Rule, this::verifyCom10Renamed);
        } catch (Exception e) {
            log.error("COM_10 計分項更名失敗：{}", e.getMessage(), e);
        }

        // Step 8: 收斂已下架的內置計分項 (一次性, 版本化, 帶後置校驗)
        // 前端不再展示 COM_09/STB_04，但 23 種子仍會寫入這兩行；用邏輯刪除對齊應用自身 deleteRule 的
        // @TableLogic 語義，保留歷史且可回滾。參考 SQL: sql/234_organic_retire_rules.sql
        try {
            versionTracker.applyOnce("organic:retire-rules-v1", this::retireOrganicRules, this::verifyRetiredRulesGone);
        } catch (Exception e) {
            log.error("自然流量下架計分項收斂失敗：{}", e.getMessage(), e);
        }

        // Step 9: STB_02「休息打烊」升級為系統過濾檔 (一次性, 版本化, 帶後置校驗)
        // 打烊不是扣分而是不加載到瀑布流，把語義寫進 condition_items，消費方不再靠索引位置猜。
        // 參考 SQL: sql/235_organic_stb02_filtered.sql
        try {
            versionTracker.applyOnce("organic:stb02-filtered-v1", this::markStb02ClosedAsFiltered, this::verifyStb02Filtered);
        } catch (Exception e) {
            log.error("STB_02 休息打烊過濾檔標記失敗：{}", e.getMessage(), e);
        }

        // Step 10: COM_04 計分項更名為「門店新客券」 (一次性, 版本化, 帶後置校驗)
        // 歷史種子腳本不得修改，故單獨登記版本鍵做一次性收斂。參考 SQL: sql/304_organic_com04_rename.sql
        try {
            versionTracker.applyOnce("organic:com04-rename-v1", this::renameCom04Rule, this::verifyCom04Renamed);
        } catch (Exception e) {
            log.error("COM_04 計分項更名失敗：{}", e.getMessage(), e);
        }

        // Step 11: COM_06/COM_07 更名為「平台會員紅包」/「平台官方神券」 (一次性, 版本化, 帶後置校驗)
        // 歷史種子腳本不得修改，故單獨登記版本鍵做一次性收斂。參考 SQL: sql/305_organic_com06_com07_rename.sql
        try {
            versionTracker.applyOnce("organic:com06-com07-rename-v1", this::renameCom06Com07Rules, this::verifyCom06Com07Renamed);
        } catch (Exception e) {
            log.error("COM_06/COM_07 計分項更名失敗：{}", e.getMessage(), e);
        }

        // Step 12: STB_05 出餐速度改為「出餐準時率」梯度 (一次性, 版本化, 帶後置校驗)
        // 舊均值口徑沒有需要保留的歷史數據：直接覆寫名稱/說明/condition_items 等同刪除舊檔位。
        // 參考 SQL: sql/307_organic_stb05_ontime_rate.sql
        try {
            versionTracker.applyOnce("organic:stb05-ontime-rate-v1", this::migrateStb05OntimeRate, this::verifyStb05OntimeRate);
        } catch (Exception e) {
            log.error("STB_05 出餐準時率遷移失敗：{}", e.getMessage(), e);
        }

        // Step 13: STB_06「拒絕接單·按次計罰扣分」改為「自動接單·固定加分」 (一次性, 版本化, 帶後置校驗)
        // 計分主體由「處罰拒單」翻轉為「獎勵開啟自動接單」，mode/score/name/description 必須一起改，
        // 否則界面保底與庫內口徑長期不一致。舊口徑的分值住在 deduction_per_order，
        // 參考 SQL: sql/310_organic_stb06_auto_accept.sql
        try {
            versionTracker.applyOnce("organic:stb06-auto-accept-v1", this::migrateStb06AutoAccept, this::verifyStb06AutoAccept);
        } catch (Exception e) {
            log.error("STB_06 自動接單計分遷移失敗：{}", e.getMessage(), e);
        }

        // Step 14: STB_03「評價得分・逐檔星級加減分」改為「店鋪綜合分・星級梯度加分」 (一次性, 版本化, 帶後置校驗)
        // 分數改由業務系統實時傳入、本項不再統計期間；舊口徑是「星級恰好等於 N 星」的一檔一價，
        // 新口徑是「綜合分 ≥ 下界」的梯度查檔，兩者無法逐檔映射（把舊的 4 星檔分當「≥4」寫回會把 4.5 星也給 4 星的分），
        // 因此不做兼容轉換：覆寫為默認梯度，但只覆寫仍是舊口徑的行，界面已配成 star_tier 的行原封不動。
        // 參考 SQL: sql/311_organic_stb03_star_tier.sql
        try {
            versionTracker.applyOnce("organic:stb03-star-tier-v1", this::migrateStb03StarTier, this::verifyStb03StarTier);
        } catch (Exception e) {
            log.error("STB_03 店鋪綜合分梯度遷移失敗：{}", e.getMessage(), e);
        }

        // Step 15: STB_05 統計窗口交給業務系統定時任務 (一次性, 版本化, 帶後置校驗)
        // 界面已移除统计天数配置：stat_days_total / stat_days_recent 置 NULL，留着会被读成「本项还能在本页调窗口」；
        // 评分说明同步为「定时任务计算、非实时传数」口径。参考 SQL: sql/312_organic_stb05_timed_source.sql
        try {
            versionTracker.applyOnce("organic:stb05-timed-source-v1", this::migrateStb05TimedSource, this::verifyStb05TimedSource);
        } catch (Exception e) {
            log.error("STB_05 準時率取數口徑遷移失敗：{}", e.getMessage(), e);
        }

        // Step 16: STB_08「取消订单·按次计罚扣分」改为「订单取消率·梯度加分」 (一次性, 版本化, 带后置校验)
        // 计分主体翻转：从「每取消一单扣 deduction_per_order 分」改为「取消率 ≤ 上界即得该档固定加分」，
        // 因此 mode（3→6）/name/description/condition_items 必须一起收敛；stat_days 保留（新口径仍按统计天数取数）。
        // 旧口径专用列 deduction_per_order 置 NULL；参考 SQL: sql/313_organic_stb08_cancel_rate.sql
        try {
            versionTracker.applyOnce("organic:stb08-cancel-rate-v1", this::migrateStb08CancelRate, this::verifyStb08CancelRate);
        } catch (Exception e) {
            log.error("STB_08 訂單取消率遷移失敗：{}", e.getMessage(), e);
        }

        // Step 17: STB_ACT 评分说明补「仅正常进行中的活动计分」口径 (一次性, 版本化, 带后置校验)
        // 界面已改为下拉选活动并直接带出名称/状态，业务口径是「已过期、失效、未开始的活动不加分」，
        // 库里不同步这句就会与界面长期不一致。参考 SQL: sql/314_organic_stb_act_scope.sql
        try {
            versionTracker.applyOnce("organic:stb-act-scope-v1", this::migrateStbActScope, this::verifyStbActScope);
        } catch (Exception e) {
            log.error("STB_ACT 活動加分口徑遷移失敗：{}", e.getMessage(), e);
        }

        // Step 18: STB_07「出餐超時·按次計罰扣分」改為「出餐時長·固定加分 + 開啟自動校正」 (一次性, 版本化, 帶後置校驗)
        // 计分主体翻转与 STB_06 同构：mode（3→1）/name/description/score 必须一起收敛，只改前端加载保底
        // 会让看库/对账口径与界面长期不一致；配置项「開啟自動校正」住在既有 prerequisites 列，
        // 不新增列（避免同时递增 LegacyCoreContracts 契约与契约测试）。旧口径专用列 stat_days / deduction_per_order 置 NULL。
        // 参考 SQL: sql/315_organic_stb07_meal_time.sql
        try {
            versionTracker.applyOnce("organic:stb07-meal-time-v1", this::migrateStb07MealTime, this::verifyStb07MealTime);
        } catch (Exception e) {
            log.error("STB_07 出餐時長計分遷移失敗：{}", e.getMessage(), e);
        }

        // Step 19: STB_09「超時接單」下架 (一次性, 版本化, 帶後置校驗)
        // 前端已从默认计分项移除并加入 RETIRED_ORGANIC_RULE_IDS，但 organic:retire-rules-v1 只覆盖 COM_09/STB_04
        // 且生产已记成功不会重跑，故单独登记新键逻辑删除 STB_09，保留历史可回滚。参考 SQL: sql/316_organic_retire_stb09.sql
        try {
            versionTracker.applyOnce("organic:retire-stb09-v1", this::retireStb09Rule, this::verifyStb09Retired);
        } catch (Exception e) {
            log.error("STB_09 超時接單下架收斂失敗：{}", e.getMessage(), e);
        }

        // Step 20: 商家扶持(PLT_03)与订单过热调控(PLT_04)合并为「流量均衡」 (一次性, 版本化, 带后置校验)
        // ES 底座难以实现减分项：把「高单量扣分」翻转为「低单量多加分、高单量少加分」的非负梯度，
        // 统计口径/订单类型/退款计入/排除商家/区域梯度统一存进 traffic_balance_config。
        // PLT_03 只在尚未合并（traffic_balance_config IS NULL）时整行收敛，避免重放覆盖运营已配置的值；
        // 旧屏蔽名单不自动沿用（含义从“只取消额外扶持”变为“取消整项均衡奖励”），region_configs 置 NULL。
        // PLT_04 逻辑删除下架（deleted=1，同 COM_09/STB_04），算分侧改由业务系统读取 traffic_balance_config。
        // 参考 SQL: sql/317_organic_traffic_balance.sql
        try {
            versionTracker.applyOnce("organic:traffic-balance-v1", this::migrateTrafficBalance, this::verifyTrafficBalance);
        } catch (Exception e) {
            log.error("流量均衡合并迁移失败：{}", e.getMessage(), e);
        }

        // Step 21: 补种两个内置计分项：店鋪維度 STB_LABEL（門店標籤）+ 商業維度 COM_SLOT（時段推薦） (一次性, 版本化, 带后置校验)
        // 两项此前只存在于前端模板（读不到时走 loadConfig 保底），库里没行会让启用/停用开关与编辑保存直接报「評分規則不存在」，
        // 必须落库。只按 rule_code 缺失时插入，不覆盖运营改过的名称/分值/启停；
        // 本步只写建表即有的列，不写 store_label_config（该列由 SchemaContractValidator 在本 Runner 之后才自愈，
        // 首启写入会报 Unknown column）：标签分值清单默认留空，运营在界面配好后经 updateRule 落库。
        // 参考 SQL: sql/322_organic_store_label_time_slot.sql
        try {
            versionTracker.applyOnce("organic:add-store-label-time-slot-v1",
                    this::seedStoreLabelAndTimeSlotRules, this::verifyStoreLabelAndTimeSlotSeeded);
        } catch (Exception e) {
            log.error("门店标签/时段推荐内置计分项补种失败：{}", e.getMessage(), e);
        }

        // Step 22: 店鋪維度內置项语义编码收编为数字编码（STB_LABEL → STB_04，STB_ACT → STB_09） (一次性, 版本化, 带后置校验)
        // 界面其余店铺项都是 STB_01~STB_08 连续编号，两项用语义后缀看着像编号错乱；且编码会同时出现在
        // 算法库配置页与门店计分详情，多一套口径就多一处漂移。本步必须跑在 Step 21 之后：
        // Step 21 仍按原编码补种（版本已记账的环境不会重跑，改常量也不会让存量库生效），本步统一收编。
        // 参考 SQL: sql/324_organic_rename_stb_codes.sql
        try {
            versionTracker.applyOnce("organic:rename-stb-code-numeric-v1",
                    this::renameStbCodesToNumeric, this::verifyStbCodesRenamed);
        } catch (Exception e) {
            log.error("店鋪維度內置计分项编码收编失败：{}", e.getMessage(), e);
        }

        // Step 23: 平台維度「配送範圍」（PLT_02A）下架 (一次性, 版本化, 带后置校验)
        // 前端已从默认计分项移除并加入 RETIRED_ORGANIC_RULE_IDS（读取侧过滤以覆盖历史库），但库里仍留着
        // 23 种子写入的该行；用逻辑删除对齐应用自身 deleteRule 的 @TableLogic 语义，保留历史可回滚。
        // 参考 SQL: sql/329_organic_retire_plt02a.sql
        try {
            versionTracker.applyOnce("organic:retire-plt02a-v1", this::retirePlt02aRule, this::verifyPlt02aRetired);
        } catch (Exception e) {
            log.error("PLT_02A 配送範圍下架收敛失败：{}", e.getMessage(), e);
        }

        // Step 24: STB_01「主營時段加分」改为五餐段独立配分 (一次性, 版本化, 带后置校验)
        // 界面已改走 TimePeriodScorePanel（时段 → 分值清单），但库里仍只有一个固定分 score，两套口径必须收收；
        // 新增专用列 time_period_config（沿用 store_label_config / traffic_balance_config 先例，已在
        // LegacyCoreContracts 登记可自愈补列）。参考 SQL: sql/330_organic_stb01_time_period.sql
        try {
            versionTracker.applyOnce("organic:stb01-time-period-v1",
                    this::migrateStb01TimePeriod, this::verifyStb01TimePeriod);
        } catch (Exception e) {
            log.error("STB_01 主營時段分時段配置收敛失败：{}", e.getMessage(), e);
        }

        // Step 25: PLT_01「距離衰減」满分改为五餐段独立配置 (一次性, 版本化, 带后置校验)
        // 界面已改走 DistanceDecayScorePanel（时段 → 满分清单 + 单一衰减系数），但库里仍只有单一满分 score；
        // 新增专用列 decay_period_config（沿用 time_period_config 先例，已在 LegacyCoreContracts 登记可自愈补列）。
        // score 保留旧满分作 legacy 引擎兜底（DECAY 模式把 score 当满分，置 0 会立即让生产距离衰减归零）。
        // 参考 SQL: sql/335_organic_plt01_decay_period.sql
        try {
            versionTracker.applyOnce("organic:plt01-decay-period-v1",
                    this::migratePlt01DecayPeriod, this::verifyPlt01DecayPeriod);
        } catch (Exception e) {
            log.error("PLT_01 距離衰減分時段满分收敛失败：{}", e.getMessage(), e);
        }

        // Step 26: 平台維度新增内置项 PLT_PRICE「全澳格價」 (一次性, 版本化, 带后置校验)
        // 商家外賣價格與全澳同類商家比價後的檔位（至低／持平），当前档位由业务系统传入，命中一檔即停不累加。
        // 新增专用列 price_level_config（沿用 time_period_config / decay_period_config 先例，已在 LegacyCoreContracts 登记可自愈补列）；
        // 本 Runner 跑在 SchemaContractValidator 之前，故迁移内先 ensure 列再写，不依赖契约时序。
        // 参考 SQL: sql/373_organic_plt_price.sql
        try {
            versionTracker.applyOnce("organic:plt-price-v1", this::seedPriceLevelRule, this::verifyPriceLevelSeeded);
        } catch (Exception e) {
            log.error("PLT_PRICE 全澳格價补种失败：{}", e.getMessage(), e);
        }

        // Step 27: COM_10 內置名稱二次收斂為「金字招牌」 (一次性, 版本化, 帶後置校驗)
        // 上一版已把舊內置名收斂為「金字招牌(廣告)」，本版按口徑去掉「(廣告)」後綴；
        // 仍以舊值本身作條件：管理員自定義過的名稱不動。參考 SQL: sql/394_organic_com10_rename_v2.sql
        try {
            versionTracker.applyOnce("organic:com10-rename-v2", this::renameCom10RuleV2, this::verifyCom10RenamedV2);
        } catch (Exception e) {
            log.error("COM_10 計分項二次更名失敗：{}", e.getMessage(), e);
        }

        // Step 28: 商業維度新增内置项 COM_POPULAR「人氣商家」 (一次性, 版本化, 帶後置校驗)
        // 新增專用列 popular_skin_config（沿用 price_level_config 先例，已在 LegacyCoreContracts 登記可自愈補列）；
        // 本 Runner 跑在 SchemaContractValidator 之前，故遷移內先 ensure 列再補種行。參考 SQL: sql/395_organic_popular_skin.sql
        try {
            versionTracker.applyOnce("organic:popular-skin-v1", this::seedPopularSkinRule, this::verifyPopularSkinSeeded);
        } catch (Exception e) {
            log.error("COM_POPULAR 人氣商家补种失败：{}", e.getMessage(), e);
        }

        // Step 29: 平台維度內置项 PLT_PRICE「全澳格價」編碼收编为數字編碼 PLT_02 (一次性, 版本化, 帶後置校驗)
        // 語義編碼與同維度其它項（PLT_01 距離衰減 / PLT_03 流量均衡）的數字編號不一致；02 號位已空。
        // 前端已加 PLT_PRICE→PLT_02 讀取別名，遷移未生效的窗口內兩邊都能正常渲染與寫庫。
        // 參考 SQL: sql/396_organic_plt_price_code_numeric.sql
        try {
            versionTracker.applyOnce("organic:plt-price-code-numeric-v1",
                    this::renamePltPriceCode, this::verifyPltPriceCodeRenamed);
        } catch (Exception e) {
            log.error("PLT_PRICE 編碼收编失败：{}", e.getMessage(), e);
        }

        // Step 30: PLT_03 流量均衡「退款訂單」收斂為固定不計入 (一次性, 版本化, 帶後置校驗)
        // 界面已刪掉「計入退款訂單」開關並寫明不計入，但計分引擎消費的是庫裡 traffic_balance_config.includeRefunded；
        // 存量為 true 的行會讓界面口徑與實際計分不一致，必須收斂為 false。
        // 參考 SQL: sql/399_organic_plt03_refund_excluded.sql
        try {
            versionTracker.applyOnce("organic:plt03-refund-excluded-v1",
                    this::excludeRefundedFromTrafficBalance, this::verifyRefundedExcluded);
        } catch (Exception e) {
            log.error("PLT_03 退款訂單固定不計入收斂失敗：{}", e.getMessage(), e);
        }

        // Step 31: 店鋪維度 STB_02「營業狀態」下架 (一次性, 版本化, 帶後置校驗)
        // 前端 2026-01 已從默認計分項目錄移除並登記進 RETIRED_ORGANIC_RULE_IDS（读取侧过滤以覆盖历史库）；
        // 本步把口徑收斂到數據側：邏輯刪除而非物理刪除，舆应用 deleteRule 的 @TableLogic 语义一致，
        // 保留历史便於對賬與回滾；號位不回收，历史行仍舆 RETIRED_PLT02A_RULE_CODE 同推。
        // 参考 SQL: sql/426_organic_retire_stb02.sql
        try {
            versionTracker.applyOnce("organic:retire-stb02-v1", this::retireStb02Rule, this::verifyStb02Retired);
        } catch (Exception e) {
            log.error("STB_02 營業狀態下架收斂失敗：{}", e.getMessage(), e);
        }

        // Step 32: STB_07「快速出餐固定加分」第二檔播种 (一次性, 版本化, 帶後置校驗)
        // 新增专用列 meal_time_quick_band（沿用 time_period_config / popular_skin_config 先例，已在
        // LegacyCoreContracts 登记可自愈补列）；本 Runner 跑在 SchemaContractValidator 之前，先 ensure 列再播种。
        // 仅列 IS NULL 的行预填默认 {15, 20}，运营已改过的值不顶。参考 SQL: sql/427_organic_stb07_meal_time_quick_band.sql
        try {
            versionTracker.applyOnce("organic:stb07-meal-time-quick-band-v1",
                    this::seedStb07MealTimeQuickBand, this::verifyStb07MealTimeQuickBand);
        } catch (Exception e) {
            log.error("STB_07 快速出餐固定加分默认档播种失败：{}", e.getMessage(), e);
        }
    }

    /**
     * 將仍為舊內置名稱的 COM_10 行更名為新名稱。
     * 以舊值本身作條件：命中 0 行說明已收斂或名稱已被管理員自定義, 兩者均屬正常, 不得無條件覆蓋。
     */
    private void renameCom10Rule() {
        int changed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET name = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'COM_10' AND name = ?",
                COM10_NEW_NAME, COM10_LEGACY_NAME);
        log.info("已更新 COM_10 計分項名稱「{}」→「{}」: {} 行", COM10_LEGACY_NAME, COM10_NEW_NAME, changed);
    }

    /** 後置校驗：查舊名稱殘留行數必須為 0（而非查新名稱存在），殘留說明 UPDATE 未打中，不記版本、下次啟動重試。 */
    private void verifyCom10Renamed() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = 'COM_10' AND name = ?",
                Integer.class, COM10_LEGACY_NAME);
        if (remains != null && remains > 0) {
            throw new IllegalStateException("COM_10 計分項仍為舊名稱「" + COM10_LEGACY_NAME + "」，更名未生效");
        }
    }

    /**
     * 將仍為舊內置名稱/舊內置說明的 COM_04 收斂為「門店新客券」。
     * 以舊值本身作條件：命中 0 行說明已收斂或名稱/說明已被管理員自定義，兩者均屬正常，不得無條件覆蓋。
     */
    private void renameCom04Rule() {
        int renamed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET name = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'COM_04' AND name = ?",
                COM04_NEW_NAME, COM04_LEGACY_NAME);
        int descChanged = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET description = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'COM_04' AND description = ?",
                COM04_NEW_DESCRIPTION, COM04_LEGACY_DESCRIPTION);
        log.info("已更新 COM_04 計分項：名稱 {} 行，說明 {} 行", renamed, descChanged);
    }

    /** 後置校驗：舊名稱與舊內置說明均不得殘留（管理員自定義的值不屬於舊內置值，不會命中）。 */
    private void verifyCom04Renamed() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule "
                        + "WHERE rule_code = 'COM_04' AND (name = ? OR description = ?)",
                Integer.class, COM04_LEGACY_NAME, COM04_LEGACY_DESCRIPTION);
        if (remains != null && remains > 0) {
            throw new IllegalStateException("COM_04 計分項仍存在舊名稱或舊說明，更名未生效");
        }
    }

    /**
     * 將仍為舊內置名稱/舊內置說明的 COM_06/COM_07 收斂為「平台會員紅包」/「平台官方神券」。
     * 名稱同時兼容歷史種子的「-按金額」後綴與早期界面顯示的不帶後綴名稱；
     * 管理員自定義過的名稱/說明不命中舊值，不會被覆蓋。
     */
    private void renameCom06Com07Rules() {
        int com06 = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET name = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'COM_06' AND name IN (?, ?)",
                COM06_NEW_NAME, COM06_LEGACY_NAMES.get(0), COM06_LEGACY_NAMES.get(1));
        int com06Desc = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET description = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'COM_06' AND description = ?",
                COM06_NEW_DESCRIPTION, COM06_LEGACY_DESCRIPTION);
        int com07 = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET name = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'COM_07' AND name IN (?, ?)",
                COM07_NEW_NAME, COM07_LEGACY_NAMES.get(0), COM07_LEGACY_NAMES.get(1));
        int com07Desc = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET description = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'COM_07' AND description = ?",
                COM07_NEW_DESCRIPTION, COM07_LEGACY_DESCRIPTION);
        log.info("已更新 COM_06/COM_07 計分項：COM_06 名稱 {} 行、說明 {} 行；COM_07 名稱 {} 行、說明 {} 行",
                com06, com06Desc, com07, com07Desc);
    }

    /** 後置校驗：COM_06/COM_07 的舊名稱與舊內置說明均不得殘留。 */
    private void verifyCom06Com07Renamed() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE "
                        + "(rule_code = 'COM_06' AND (name IN (?, ?) OR description = ?)) OR "
                        + "(rule_code = 'COM_07' AND (name IN (?, ?) OR description = ?))",
                Integer.class,
                COM06_LEGACY_NAMES.get(0), COM06_LEGACY_NAMES.get(1), COM06_LEGACY_DESCRIPTION,
                COM07_LEGACY_NAMES.get(0), COM07_LEGACY_NAMES.get(1), COM07_LEGACY_DESCRIPTION);
        if (remains != null && remains > 0) {
            throw new IllegalStateException("COM_06/COM_07 計分項仍存在舊名稱或舊說明，更名未生效");
        }
    }

    /** 逻辑删除已下架的内置计分项（保留历史、可回滚，与应用 deleteRule 的 @TableLogic 语义一致）。 */
    private void retireOrganicRules() {
        int changed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET deleted = 1, updated_by = 'system' WHERE deleted = 0 AND rule_code IN ("
                        + retiredPlaceholders() + ")",
                RETIRED_RULE_CODES.toArray());
        log.info("已逻辑删除下架計分項 {}: {} 行", RETIRED_RULE_CODES, changed);
    }

    /** 后置校验：下架编码不得再有未删除的残留行，残留说明 UPDATE 未打中，不记版本、下次启动重试。 */
    private void verifyRetiredRulesGone() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE deleted = 0 AND rule_code IN ("
                        + retiredPlaceholders() + ")",
                Integer.class, RETIRED_RULE_CODES.toArray());
        if (remains != null && remains > 0) {
            throw new IllegalStateException("下架計分項仍有 " + remains + " 行未收斂：" + RETIRED_RULE_CODES);
        }
    }

    private static String retiredPlaceholders() {
        return RETIRED_RULE_CODES.stream().map(code -> "?").collect(Collectors.joining(", "));
    }

    /**
     * 把 STB_02 第 4 槽（休息打烊）标记为系统过滤档：condition 改為 filtered、分值归 0；
     * 评分说明仅在仍为旧内置文案时同步，管理员自定义过的不覆盖。
     */
    private void markStb02ClosedAsFiltered() {
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT id, condition_items FROM biz_organic_score_rule WHERE rule_code = 'STB_02' AND deleted = 0")) {
            List<Map<String, Object>> items = parseConditionItems(row.get("condition_items"));
            if (items == null || items.size() <= STB02_CLOSED_INDEX) {
                continue;
            }
            Map<String, Object> closed = items.get(STB02_CLOSED_INDEX);
            if (FILTERED_CONDITION.equals(closed.get("condition"))) {
                continue;
            }
            closed.put("condition", FILTERED_CONDITION);
            closed.put("score", 0);
            writeConditionItems(row.get("id"), items);
            log.info("已將 STB_02 第 {} 檔（休息打烊）標記為系統過濾檔", STB02_CLOSED_INDEX + 1);
        }
        int descChanged = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET description = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_02' AND deleted = 0 AND description LIKE ?",
                STB02_NEW_DESCRIPTION, "%" + STB02_LEGACY_DESC_MARKER + "%");
        if (descChanged > 0) {
            log.info("已同步 STB_02 評分說明：{} 行", descChanged);
        }
    }

    /** 后置校验：第 4 槽必须是 filtered（槽位不足或为空的行无标记可加，不视为失败）。 */
    private void verifyStb02Filtered() {
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT condition_items FROM biz_organic_score_rule WHERE rule_code = 'STB_02' AND deleted = 0")) {
            List<Map<String, Object>> items = parseConditionItems(row.get("condition_items"));
            if (items == null || items.size() <= STB02_CLOSED_INDEX) {
                continue;
            }
            if (!FILTERED_CONDITION.equals(items.get(STB02_CLOSED_INDEX).get("condition"))) {
                throw new IllegalStateException("STB_02 休息打烊檔仍未標記為系統過濾檔，遷移未生效");
            }
        }
    }

    /**
     * 把 STB_05 整行收斂為「出餐準時率」梯度：名稱、說明與 condition_items 一律覆寫。
     * 舊均值口徑（over_avg_deduction / 主輔營達標）沒有需要保留的歷史數據，覆寫即等同刪除舊檔位。
     */
    private void migrateStb05OntimeRate() {
        int changed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET name = ?, description = ?, condition_items = ?, "
                        + "stat_days_total = COALESCE(stat_days_total, 7), updated_by = 'system' "
                        + "WHERE rule_code = 'STB_05' AND deleted = 0",
                STB05_NEW_NAME, STB05_NEW_DESCRIPTION, buildStb05ConditionItems());
        log.info("已將 STB_05 出餐計分改為準時率梯度：{} 行", changed);
    }

    /** 按默認梯度生成 condition_items JSON（rate=率下界、score=分值，順序即匹配順序）。 */
    private String buildStb05ConditionItems() {
        List<Map<String, Object>> items = new ArrayList<>();
        for (int i = 0; i < STB05_DEFAULT_RATES.length; i++) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("condition", ONTIME_RATE_CONDITION);
            item.put("rate", STB05_DEFAULT_RATES[i]);
            item.put("score", STB05_DEFAULT_SCORES[i]);
            items.add(item);
        }
        try {
            return CONDITION_JSON.writeValueAsString(items);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("STB_05 準時率檔位序列化失敗", e);
        }
    }

    /**
     * 後置校驗：STB_05 若存在，名稱必須是新名且 condition_items 必須是準時率梯度；
     * 不存在不算失敗（未播種的環境由前端默認梯度兌底）。
     */
    private void verifyStb05OntimeRate() {
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT name, condition_items FROM biz_organic_score_rule WHERE rule_code = 'STB_05' AND deleted = 0")) {
            if (!STB05_NEW_NAME.equals(row.get("name"))) {
                throw new IllegalStateException("STB_05 名稱未收斂為「" + STB05_NEW_NAME + "」：" + row.get("name"));
            }
            List<Map<String, Object>> items = parseConditionItems(row.get("condition_items"));
            if (items == null || items.isEmpty()
                    || !ONTIME_RATE_CONDITION.equals(items.get(0).get("condition"))
                    || items.get(0).get("rate") == null) {
                throw new IllegalStateException("STB_05 檔位不是準時率梯度，遷移未生效");
            }
        }
    }

    /**
     * 把 STB_06 整行收敛为「自動接單」固定加分：名称、说明、计分方式与分值一律覆写。
     * 旧口径（每拒一单扣 deduction_per_order 分）没有需要保留的历史数据；score 仅在未配置（=0，
     * 旧界面从不写 score）时补默认 50 分，避免把管理员在界面上调过的分值顶掉。
     * 旧口径专用列 stat_days / deduction_per_order 置 NULL：留着会让看库的人误以为本项还在按次扣分。
     */
    private void migrateStb06AutoAccept() {
        int changed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET name = ?, description = ?, mode = ?, "
                        + "score = COALESCE(NULLIF(score, 0), ?), stat_days = NULL, deduction_per_order = NULL, "
                        + "updated_by = 'system' "
                        + "WHERE rule_code = 'STB_06' AND deleted = 0",
                STB06_NEW_NAME, STB06_NEW_DESCRIPTION, MODE_RULE_BONUS, STB06_DEFAULT_SCORE);
        log.info("已將 STB_06 拒絕接單計罰改為自動接單固定加分：{} 行", changed);
    }

    /**
     * 后置校验：STB_06 若存在，必须是加分口径（名称/方式/正分值）且不得残留旧口径列；
     * 不满足则抛出让启动暴露（不记版本、下次启动重试）。不存在不算失败（未播种的环境由前端默认分值兜底）。
     */
    private void verifyStb06AutoAccept() {
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT name, mode, score, stat_days, deduction_per_order FROM biz_organic_score_rule "
                        + "WHERE rule_code = 'STB_06' AND deleted = 0")) {
            if (!STB06_NEW_NAME.equals(row.get("name"))) {
                throw new IllegalStateException("STB_06 名称未收敛为「" + STB06_NEW_NAME + "」：" + row.get("name"));
            }
            if (!(row.get("mode") instanceof Number) || ((Number) row.get("mode")).intValue() != MODE_RULE_BONUS) {
                throw new IllegalStateException("STB_06 計分方式不是規則加分（mode=" + row.get("mode") + "），遷移未生效");
            }
            if (!(row.get("score") instanceof Number) || ((Number) row.get("score")).intValue() <= 0) {
                throw new IllegalStateException("STB_06 固定加分未配置（score=" + row.get("score") + "），遷移未生效");
            }
            if (row.get("stat_days") != null || row.get("deduction_per_order") != null) {
                throw new IllegalStateException("STB_06 仍殘留舊按次計罰配置（stat_days / deduction_per_order），遷移未生效");
            }
        }
    }

    /**
     * 把 STB_03 收敛为「店鋪綜合分」星級梯度加分：名称/说明以旧内置值为条件只改一次，
     * condition_items 只覆写仍是旧口径（逐档固定/动态加减分）的行，界面已配成 star_tier 的保留。
     * 旧口径专用列 stat_days 置 NULL：本项不再统计期间，留着会被读成「仍按 N 天滚动统计」。
     */
    private void migrateStb03StarTier() {
        int renamed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET name = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_03' AND deleted = 0 AND name = ?",
                STB03_NEW_NAME, STB03_LEGACY_NAME);
        int descChanged = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET description = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_03' AND deleted = 0 AND description = ?",
                STB03_NEW_DESCRIPTION, STB03_LEGACY_DESCRIPTION);
        int banded = 0;
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT id, condition_items FROM biz_organic_score_rule WHERE rule_code = 'STB_03' AND deleted = 0")) {
            List<Map<String, Object>> items = parseConditionItems(row.get("condition_items"));
            if (isStarTierGradient(items)) {
                continue;
            }
            writeConditionItems(row.get("id"), buildStarTierItems());
            banded++;
        }
        int cleared = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET stat_days = NULL, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_03' AND deleted = 0 AND stat_days IS NOT NULL");
        log.info("已將 STB_03 評價得分改為店鋪綜合分梯度加分：名稱 {} 行、說明 {} 行、檔位 {} 行、清空統計天數 {} 行",
                renamed, descChanged, banded, cleared);
    }

    /** condition_items 是否已是店铺综合分梯度：每一项都得是带 star 下界的 star_tier，混有旧口径项即视为未收敛 */
    private boolean isStarTierGradient(List<Map<String, Object>> items) {
        if (items == null || items.isEmpty()) {
            return false;
        }
        return items.stream().allMatch(item -> STAR_TIER_CONDITION.equals(item.get("condition"))
                && item.get("star") instanceof Number);
    }

    /** 按默认梯度生成 STB_03 condition_items（star=分数下界、score=固定加分，顺序即匹配顺序，从高到低） */
    private List<Map<String, Object>> buildStarTierItems() {
        List<Map<String, Object>> items = new ArrayList<>();
        for (int i = 0; i < STB03_DEFAULT_STARS.length; i++) {
            Map<String, Object> band = new LinkedHashMap<>();
            band.put("condition", STAR_TIER_CONDITION);
            band.put("star", STB03_DEFAULT_STARS[i]);
            band.put("score", STB03_DEFAULT_SCORES[i]);
            items.add(band);
        }
        return items;
    }

    /**
     * 后置校验：STB_03 不得残留旧内置名称/旧内置说明，不得残留 stat_days，
     * condition_items 若非空则必须已是 star_tier 梯度。未播种（无行）不算失败，由前端默认梯度兜底。
     */
    private void verifyStb03StarTier() {
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT name, description, condition_items, stat_days FROM biz_organic_score_rule "
                        + "WHERE rule_code = 'STB_03' AND deleted = 0")) {
            if (STB03_LEGACY_NAME.equals(row.get("name"))) {
                throw new IllegalStateException("STB_03 名称仍为旧内置「" + STB03_LEGACY_NAME + "」，迁移未生效");
            }
            if (STB03_LEGACY_DESCRIPTION.equals(row.get("description"))) {
                throw new IllegalStateException("STB_03 评分说明仍是旧内置文案，迁移未生效");
            }
            if (row.get("stat_days") != null) {
                throw new IllegalStateException("STB_03 仍残留统计天数（stat_days=" + row.get("stat_days") + "），迁移未生效");
            }
            List<Map<String, Object>> items = parseConditionItems(row.get("condition_items"));
            if (items != null && !items.isEmpty() && !isStarTierGradient(items)) {
                throw new IllegalStateException("STB_03 档位不是店铺综合分梯度（condition=star_tier），迁移未生效");
            }
        }
    }

    /**
     * 把 STB_05 的统计窗口交给业务系统定时任务：说明文案以两个已知内置值为条件收敛（管理员自定义的不顶），
     * stat_days_total / stat_days_recent 置 NULL，避免界面已移除该配置而库里还留着窗口值。
     */
    private void migrateStb05TimedSource() {
        int descChanged = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET description = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_05' AND deleted = 0 AND description IN (?, ?)",
                STB05_TIMED_DESCRIPTION, STB05_LEGACY_DESCRIPTIONS.get(0), STB05_LEGACY_DESCRIPTIONS.get(1));
        int cleared = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET stat_days_total = NULL, stat_days_recent = NULL, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_05' AND deleted = 0 "
                        + "AND (stat_days_total IS NOT NULL OR stat_days_recent IS NOT NULL)");
        log.info("已將 STB_05 出餐準時率改為定時任務取數：說明 {} 行、清空統計窗口 {} 行", descChanged, cleared);
    }

    /** 后置校验：STB_05 不得残留两个旧内置说明，也不得残留统计窗口列；未播种不算失败。 */
    private void verifyStb05TimedSource() {
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT description, stat_days_total, stat_days_recent FROM biz_organic_score_rule "
                        + "WHERE rule_code = 'STB_05' AND deleted = 0")) {
            if (STB05_LEGACY_DESCRIPTIONS.contains(row.get("description"))) {
                throw new IllegalStateException("STB_05 评分说明仍是旧内置文案，定時任務口徑未寫回");
            }
            if (row.get("stat_days_total") != null || row.get("stat_days_recent") != null) {
                throw new IllegalStateException("STB_05 仍残留统计窗口列（stat_days_total / stat_days_recent），迁移未生效");
            }
        }
    }

    /**
     * 把 STB_08 由「取消订单·按次计罚扣分」收敛为「订单取消率·梯度加分」：
     * mode（3→6）/名称/说明/档位一起改写，档位只覆写仍是旧口径的行（界面已配成新梯度则保留）；
     * stat_days 保留并仅在未配置时补默认 30 天（新口径仍按统计天数取数），
     * 旧口径专用的 deduction_per_order 置 NULL，留着会被读成「本项还在按次扣分」。
     */
    private void migrateStb08CancelRate() {
        int renamed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET name = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_08' AND deleted = 0 AND name = ?",
                STB08_NEW_NAME, STB08_LEGACY_NAME);
        int descChanged = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET description = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_08' AND deleted = 0 AND description = ?",
                STB08_NEW_DESCRIPTION, STB08_LEGACY_DESCRIPTION);
        int modeChanged = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET mode = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_08' AND deleted = 0 AND mode <> ?",
                MODE_CONDITIONAL, MODE_CONDITIONAL);
        int daysFilled = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET stat_days = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_08' AND deleted = 0 AND (stat_days IS NULL OR stat_days <= 0)",
                STB08_DEFAULT_STAT_DAYS);
        int perOrderCleared = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET deduction_per_order = NULL, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_08' AND deleted = 0 AND deduction_per_order IS NOT NULL");
        int banded = 0;
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT id, condition_items FROM biz_organic_score_rule WHERE rule_code = 'STB_08' AND deleted = 0")) {
            List<Map<String, Object>> items = parseConditionItems(row.get("condition_items"));
            if (isCancelRateGradient(items)) {
                continue;
            }
            writeConditionItems(row.get("id"), buildCancelRateItems());
            banded++;
        }
        log.info("已將 STB_08 取消訂單計罰改為訂單取消率梯度加分：名稱 {} 行、說明 {} 行、方式 {} 行、檔位 {} 行、補統計天數 {} 行、清空每單扣分 {} 行",
                renamed, descChanged, modeChanged, banded, daysFilled, perOrderCleared);
    }

    /** condition_items 是否已是取消率梯度：至少一档带 rate 的 cancel_rate_max，且带一个 minOrders 门槛项，不得混有旧口径项 */
    private boolean isCancelRateGradient(List<Map<String, Object>> items) {
        if (items == null || items.isEmpty()) {
            return false;
        }
        boolean hasBand = false;
        boolean hasSample = false;
        for (Map<String, Object> item : items) {
            Object condition = item.get("condition");
            if (CANCEL_RATE_CONDITION.equals(condition)) {
                if (!(item.get("rate") instanceof Number)) {
                    return false;
                }
                hasBand = true;
            } else if (CANCEL_SAMPLE_CONDITION.equals(condition)) {
                if (!(item.get("minOrders") instanceof Number)) {
                    return false;
                }
                hasSample = true;
            } else {
                return false;
            }
        }
        return hasBand && hasSample;
    }

    /** 按默认梯度生成 STB_08 condition_items（上界升序即匹配顺序，门槛项固定放末位） */
    private List<Map<String, Object>> buildCancelRateItems() {
        List<Map<String, Object>> items = new ArrayList<>();
        for (int i = 0; i < STB08_DEFAULT_RATES.length; i++) {
            Map<String, Object> band = new LinkedHashMap<>();
            band.put("condition", CANCEL_RATE_CONDITION);
            band.put("rate", STB08_DEFAULT_RATES[i]);
            band.put("score", STB08_DEFAULT_SCORES[i]);
            items.add(band);
        }
        Map<String, Object> sample = new LinkedHashMap<>();
        sample.put("condition", CANCEL_SAMPLE_CONDITION);
        sample.put("minOrders", STB08_DEFAULT_MIN_ORDERS);
        sample.put("score", 0);
        items.add(sample);
        return items;
    }

    /**
     * 后置校验：STB_08 必须是加分口径（方式/档位/正统计天数）且旧口径列已清空；未播种不算失败。
     * 名称与说明只要求「不残留旧内置值」：migrate 以旧内置值作条件不顶管理员自定义文案，
     * 因此此处不能要求名称必等于新名，否则管理员改过名的环境永远记不上版本。
     * stat_days 必须为正：新口径无统计窗口就无法取取消率，为 0/NULL 说明迁移没打中。
     */
    private void verifyStb08CancelRate() {
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT name, description, mode, stat_days, deduction_per_order, condition_items FROM biz_organic_score_rule "
                        + "WHERE rule_code = 'STB_08' AND deleted = 0")) {
            if (STB08_LEGACY_NAME.equals(row.get("name"))) {
                throw new IllegalStateException("STB_08 名称仍为旧内置「" + STB08_LEGACY_NAME + "」，迁移未生效");
            }
            if (STB08_LEGACY_DESCRIPTION.equals(row.get("description"))) {
                throw new IllegalStateException("STB_08 评分说明仍是旧内置文案，迁移未生效");
            }
            if (!(row.get("mode") instanceof Number) || ((Number) row.get("mode")).intValue() != MODE_CONDITIONAL) {
                throw new IllegalStateException("STB_08 计分方式不是条件计分（mode=" + row.get("mode") + "），迁移未生效");
            }
            if (!(row.get("stat_days") instanceof Number) || ((Number) row.get("stat_days")).intValue() <= 0) {
                throw new IllegalStateException("STB_08 缺少统计天数（stat_days=" + row.get("stat_days") + "），迁移未生效");
            }
            if (row.get("deduction_per_order") != null) {
                throw new IllegalStateException("STB_08 仍残留每單扣分配置（deduction_per_order），迁移未生效");
            }
            List<Map<String, Object>> items = parseConditionItems(row.get("condition_items"));
            if (items != null && !items.isEmpty() && !isCancelRateGradient(items)) {
                throw new IllegalStateException("STB_08 档位不是订单取消率梯度（cancel_rate_max + cancel_min_orders），迁移未生效");
            }
        }
    }

    /**
     * STB_ACT 评分说明补「仅正常进行中的活动计分」口径：只在这两个已知内置值上同步，
     * 管理员自定义过的说明不命中旧值、不会被顶掉。名称本就是「活動加分」，不需改。
     * 按种子编码 STB_ACT 定位是成立的：本步跑在 Step 22 编码收编之前，存量库当时仍是 STB_ACT。
     */
    private void migrateStbActScope() {
        int descChanged = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET description = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_ACT' AND deleted = 0 AND description IN (?, ?)",
                STB_ACT_NEW_DESCRIPTION, STB_ACT_LEGACY_DESCRIPTIONS.get(0), STB_ACT_LEGACY_DESCRIPTIONS.get(1));
        log.info("已同步 STB_ACT 活動加分評分說明（僅進行中活動計分）：{} 行", descChanged);
    }

    /** 后置校验：两个旧内置说明都不得残留（自定义说明不属于旧内置值，不会命中）。 */
    private void verifyStbActScope() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = 'STB_ACT' AND deleted = 0 AND description IN (?, ?)",
                Integer.class, STB_ACT_LEGACY_DESCRIPTIONS.get(0), STB_ACT_LEGACY_DESCRIPTIONS.get(1));
        if (remains != null && remains > 0) {
            throw new IllegalStateException("STB_ACT 评分说明仍是旧内置文案，活动口径未写回");
        }
    }

    /**
     * 把 STB_07 整行收敛为「出餐時長」固定加分：名称/说明以旧内置值为条件只改仍写着旧口径的行（管理员自定义不顶），
     * mode 3→1、score 仅在未配置（=0，旧界面把分放在 deduction_per_order）时补默认 50 分，
     * 「開啟自動校正」播种进既有 prerequisites 列；旧口径专用列 stat_days / deduction_per_order 置 NULL，
     * 留着会被读成「本项还在按次扣分」。参考 SQL: sql/315_organic_stb07_meal_time.sql
     */
    private void migrateStb07MealTime() {
        int renamed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET name = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_07' AND deleted = 0 AND name = ?",
                STB07_NEW_NAME, STB07_LEGACY_NAME);
        int descChanged = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET description = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_07' AND deleted = 0 AND description = ?",
                STB07_NEW_DESCRIPTION, STB07_LEGACY_DESCRIPTION);
        int modeChanged = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET mode = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_07' AND deleted = 0 AND mode <> ?",
                MODE_RULE_BONUS, MODE_RULE_BONUS);
        int scoreFilled = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET score = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_07' AND deleted = 0 AND COALESCE(score, 0) <= 0",
                STB07_DEFAULT_SCORE);
        int prereqSeeded = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET prerequisites = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_07' AND deleted = 0 AND (prerequisites IS NULL OR prerequisites = '')",
                STB07_AUTO_CORRECT_PREREQUISITE);
        int legacyCleared = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET stat_days = NULL, deduction_per_order = NULL, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_07' AND deleted = 0 "
                        + "AND (stat_days IS NOT NULL OR deduction_per_order IS NOT NULL)");
        log.info("已將 STB_07 出餐超時計罰改為出餐時長固定加分：名稱 {} 行、說明 {} 行、方式 {} 行、分值 {} 行、自動校正 {} 行、清空舊口徑列 {} 行",
                renamed, descChanged, modeChanged, scoreFilled, prereqSeeded, legacyCleared);
    }

    /**
     * 后置校验：STB_07 若存在，必须是加分口径（方式/正分值）且旧按次计罚列已清空；未播种不算失败。
     * 名称与说明只要求「不残留旧内置值」，prerequisites 不校验：
     * 它是运营可随时关闭的开关，若要求必等播种值，管理员在记版本前关掉就会永远记不上版本。
     */
    private void verifyStb07MealTime() {
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT name, description, mode, score, stat_days, deduction_per_order FROM biz_organic_score_rule "
                        + "WHERE rule_code = 'STB_07' AND deleted = 0")) {
            if (STB07_LEGACY_NAME.equals(row.get("name"))) {
                throw new IllegalStateException("STB_07 名称仍为旧内置「" + STB07_LEGACY_NAME + "」，迁移未生效");
            }
            if (STB07_LEGACY_DESCRIPTION.equals(row.get("description"))) {
                throw new IllegalStateException("STB_07 评分说明仍是旧内置文案，迁移未生效");
            }
            if (!(row.get("mode") instanceof Number) || ((Number) row.get("mode")).intValue() != MODE_RULE_BONUS) {
                throw new IllegalStateException("STB_07 計分方式不是規則加分（mode=" + row.get("mode") + "），迁移未生效");
            }
            if (!(row.get("score") instanceof Number) || ((Number) row.get("score")).intValue() <= 0) {
                throw new IllegalStateException("STB_07 固定加分未配置（score=" + row.get("score") + "），迁移未生效");
            }
            if (row.get("stat_days") != null || row.get("deduction_per_order") != null) {
                throw new IllegalStateException("STB_07 仍殘留舊按次計罰配置（stat_days / deduction_per_order），迁移未生效");
            }
        }
    }

    /** 逻辑删除已下架的 STB_09「超時接單」（保留历史可回滚，与应用 deleteRule 的 @TableLogic 语义一致）。 */
    private void retireStb09Rule() {
        int changed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET deleted = 1, updated_by = 'system' "
                        + "WHERE deleted = 0 AND rule_code = ?",
                RETIRED_STB09_RULE_CODE);
        log.info("已逻辑删除下架計分項 {}：{} 行", RETIRED_STB09_RULE_CODE, changed);
    }

    /** 后置校验：下架编码不得再有未删除的残留行，残留说明 UPDATE 未打中，不记版本、下次启动重试。 */
    private void verifyStb09Retired() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE deleted = 0 AND rule_code = ?",
                Integer.class, RETIRED_STB09_RULE_CODE);
        if (remains != null && remains > 0) {
            throw new IllegalStateException("下架計分項 " + RETIRED_STB09_RULE_CODE + " 仍有 " + remains + " 行未收斂");
        }
    }

    /** 逻辑删除已下架的 PLT_02A「配送範圍」（保留历史可回滚，与应用 deleteRule 的 @TableLogic 语义一致）。 */
    private void retirePlt02aRule() {
        int changed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET deleted = 1, updated_by = 'system' "
                        + "WHERE deleted = 0 AND rule_code = ?",
                RETIRED_PLT02A_RULE_CODE);
        log.info("已逻辑删除下架計分項 {}：{} 行", RETIRED_PLT02A_RULE_CODE, changed);
    }

    /**
     * 逻辑删除已下架的 STB_02「營業狀態」（同 PLT_02A/STB_09 先例，保留历史可回滚，与应用 deleteRule
     * 的 @TableLogic 语义一致）：与前端 RETIRED_ORGANIC_RULE_IDS 同步下架，不取销历史行、不改写
     * condition_items 或商家权重分旧行，回滚只需将 deleted 改回 0 并从前端 RETIRED 列表同步移除。
     */
    private void retireStb02Rule() {
        int changed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET deleted = 1, updated_by = 'system' "
                        + "WHERE deleted = 0 AND rule_code = ?",
                RETIRED_STB02_RULE_CODE);
        log.info("已逻辑删除下架計分項 {}：{} 行", RETIRED_STB02_RULE_CODE, changed);
    }

    /** 后置校验：与 retireStb02Rule 同口径——只断言 deleted=0 的残留行为 0，未播种（查无该行）不算失败。 */
    private void verifyStb02Retired() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE deleted = 0 AND rule_code = ?",
                Integer.class, RETIRED_STB02_RULE_CODE);
        if (remains != null && remains > 0) {
            throw new IllegalStateException("下架計分項 " + RETIRED_STB02_RULE_CODE + " 仍有 " + remains + " 行未收斂");
        }
    }

    /**
     * STB_07「快速出餐固定加分」默认档播种：
     * 1. 先 ensure 列存在（本 Runner 跑在 SchemaContractValidator 之前，新库首启契约还未自愈补列）；
     * 2. 仅对 meal_time_quick_band IS NULL 且 deleted = 0 的行预填 {15, 20}，
     *    运营已修改过的值不顶（同 time_period_config / popular_skin_config 先例）。
     * 3. 未播种环境（无 STB_07 行）命中 0 行属正常，不报错。
     */
    private void seedStb07MealTimeQuickBand() {
        ensureMealTimeQuickBandColumn();
        int changed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET meal_time_quick_band = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'STB_07' AND deleted = 0 AND meal_time_quick_band IS NULL",
                STB07_MEAL_TIME_QUICK_BAND_DEFAULT);
        log.info("已为 STB_07 播种快速出餐默认档 {maxMinutes:15, score:20}：{} 行", changed);
    }

    /**
     * 后置校验：存在且已删除=0 的 STB_07 行必须已拿到非 NULL 的 meal_time_quick_band；
     * 未播种（无行）不算失败，新行将由界面写入。
     */
    private void verifyStb07MealTimeQuickBand() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = 'STB_07' AND deleted = 0 "
                        + "AND meal_time_quick_band IS NULL",
                Integer.class);
        if (remains != null && remains > 0) {
            throw new IllegalStateException("STB_07 meal_time_quick_band 默认档未写入，残留 " + remains + " 行 NULL");
        }
    }

    /** 与 ensureTimePeriodConfigColumn 同口径：新列在本 Runner 跑时契约还未建，先自行补列；列就绪探测走「查该列空结果集」，H2 与 MySQL 都成立。 */
    private void ensureMealTimeQuickBandColumn() {
        if (mealTimeQuickBandColumnReady()) return;
        jdbcTemplate.execute("ALTER TABLE `biz_organic_score_rule` ADD COLUMN `meal_time_quick_band` TEXT DEFAULT NULL "
                + "COMMENT '出餐時長快速出餐固定加分第二檔 JSON（{maxMinutes,score}，僅 STB_07）'");
        log.info("已为 biz_organic_score_rule 补上 meal_time_quick_band 列（旧库自愈）");
    }

    /**
     * 列就绪探测：直接查该列的空结果集，MySQL 与测试用 H2 都成立。
     * 不用 INFORMATION_SCHEMA + DATABASE()（H2 下 TABLE_SCHEMA 与 DATABASE() 永不相等，会把已有列误判为缺失、
     * 造成每次启动重复 ALTER 报「列已存在」），也不用 queryForObject（零行抛 EmptyResultDataAccessException
     * 会把「列存在」错报成「列缺失」）；只看语法是否成立。
     */
    private boolean mealTimeQuickBandColumnReady() {
        try {
            jdbcTemplate.query("SELECT meal_time_quick_band FROM biz_organic_score_rule WHERE 1 = 0", rs -> { });
            return true;
        } catch (DataAccessException e) {
            return false;
        }
    }

    /**
     * 后置校验：与 migrate 同口径——只断言「deleted=0 的 PLT_02A 残留行数必须为 0」，
     * 不断言名称等于某个值（管理员改过名也不影响下架是否生效）；未播种（查无该行）不算失败。
     */
    private void verifyPlt02aRetired() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE deleted = 0 AND rule_code = ?",
                Integer.class, RETIRED_PLT02A_RULE_CODE);
        if (remains != null && remains > 0) {
            throw new IllegalStateException("下架計分項 " + RETIRED_PLT02A_RULE_CODE + " 仍有 " + remains + " 行未收斂");
        }
    }

    /**
     * 把 STB_01 的固定分收敛为分時段配置：逐行读回 score 再写 JSON，不拼 SQL。
     * 先确保列存在：本 Runner 跑在 SchemaContractValidator（@Order 最大值）之前，
     * 新库首启时契约还未自愈补列，直接引用会因「unknown column」失败并拖到第二次启动才生效。
     * 以「time_period_config IS NULL」作守卫：运营已在界面配过分時段清单的行绝不再顶掉；
     * score 为 NULL 时写空清单（不猜分值，留给运营配），非 NULL 时把原值放进午餐一档并把 score 置 0。
     */
    private void migrateStb01TimePeriod() {
        ensureTimePeriodConfigColumn();
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, score FROM biz_organic_score_rule"
                        + " WHERE rule_code = ? AND deleted = 0 AND time_period_config IS NULL",
                MAIN_TIME_SLOT_RULE_CODE);
        int changed = 0;
        for (Map<String, Object> row : rows) {
            Object rawScore = row.get("score");
            String config = rawScore instanceof Number
                    ? "{\"items\":[{\"periodValue\":\"" + MAIN_TIME_SLOT_DEFAULT_PERIOD
                            + "\",\"periodName\":\"" + MAIN_TIME_SLOT_DEFAULT_PERIOD_NAME
                            + "\",\"score\":" + ((Number) rawScore).intValue() + "}]}"
                    : "{\"items\":[]}";
            changed += jdbcTemplate.update(
                    "UPDATE biz_organic_score_rule SET time_period_config = ?, score = 0, updated_by = 'system' WHERE id = ?",
                    config, row.get("id"));
        }
        log.info("已將 STB_01 主營時段收敛為分時段配置：{} 行（原固定分已移入午餐一档并置 0）", changed);
    }

    /**
     * 补列 time_period_config（不吞异常）：不存在才 ADD COLUMN。
     * DDL 与 LegacyCoreContracts.organicScoreRuleContract 的 ColumnSpec 逐字一致，
     * 两边谁先执行都不会出现同列两形；ALTER 失败必须抛出，否则会被误记为已迁移（金字招牌历史事故）。
     */
    private void ensureTimePeriodConfigColumn() {
        if (timePeriodConfigColumnReady()) return;
        jdbcTemplate.execute("ALTER TABLE `biz_organic_score_rule` ADD COLUMN `time_period_config` TEXT DEFAULT NULL "
                + "COMMENT '主營時段分時段計分配置 JSON（[{periodValue,periodName,score}]，僅 STB_01）'");
        log.info("已補列 biz_organic_score_rule.time_period_config");
    }

    /**
     * 列就绪探测：直接查该列的空结果集，MySQL 与测试用 H2 都成立。
     * 两个坑都踩过：
     * - INFORMATION_SCHEMA + DATABASE() 在 H2 下 TABLE_SCHEMA（schema 名）与 DATABASE()（库名）永不相等，
     *   会把已有列误判为缺失；生产虽不受影响，但那条路径无法被单测覆盖，等于把补列逻辑留在没测过的状态。
     * - queryForObject 在零行时抛 EmptyResultDataAccessException，会把「列存在」错报成「列缺失」，
     *   造成每次启动重复 ALTER 并报「列已存在」——生产也会坏。因此用 query + 空回调，只看语法是否成立。
     * 这里的 catch 只是探测，真正的补列失败仍由上方 ALTER 抛出。
     */
    private boolean timePeriodConfigColumnReady() {
        try {
            jdbcTemplate.query("SELECT time_period_config FROM biz_organic_score_rule WHERE 1 = 0", rs -> { });
            return true;
        } catch (DataAccessException e) {
            return false;
        }
    }

    /**
     * 后置校验：与 migrate 守卫同口径——只断言「不再有 time_period_config IS NULL 的在用 STB_01 行」，
     * 不断言 JSON 内容或名称（运营改过配置后仍属正常）；未播种（查无该行）不算失败。
     */
    private void verifyStb01TimePeriod() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule"
                        + " WHERE rule_code = ? AND deleted = 0 AND time_period_config IS NULL",
                Integer.class, MAIN_TIME_SLOT_RULE_CODE);
        if (remains != null && remains > 0) {
            throw new IllegalStateException("STB_01 主營時段仍有 " + remains + " 行未写入 time_period_config，迁移未生效");
        }
    }

    /* ────────── Step 25: PLT_01 距離衰減分時段满分 ────────── */

    /** PLT_01 距離衰減规则编码 */
    private static final String DISTANCE_DECAY_RULE_CODE = "PLT_01";
    /** PLT_01 旧内置计分说明（作迁移守卫条件，绝不顶掉管理员自定义文案） */
    private static final String PLT01_OLD_DESCRIPTION = "滿分按衰減係數×距離遞減，距離越遠得分越低";
    /** PLT_01 新计分说明（与前端模板口径一致） */
    private static final String PLT01_NEW_DESCRIPTION = "滿分按時段獨立配置，得分 = 滿分（當前時段） - 衰減係數 × 距離，距離越遠得分越低";
    /** 改造前单一满分：五时段全预填该值，运营未调整前各时段口径与旧满分一致 */
    private static final int PLT01_DEFAULT_MAX_SCORE = 100;

    /**
     * 把 PLT_01 的单一满分收敛为分時段满分配置：五时段全预填旧满分 100。
     * 先确保列存在（本 Runner 跑在 SchemaContractValidator 之前，新库首启契约还未自愈补列）；
     * 以「decay_period_config IS NULL」作守卫：运营已在界面配过满分清单的行绝不再顶掉；
     * 计分说明以旧内置值作条件更新；score 保留旧满分作 legacy 引擎兜底，不置 0。
     */
    private void migratePlt01DecayPeriod() {
        ensureDecayPeriodConfigColumn();
        int changed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET decay_period_config = ?, updated_by = 'system' "
                        + "WHERE rule_code = ? AND deleted = 0 AND decay_period_config IS NULL",
                buildDecayPeriodConfigJson(), DISTANCE_DECAY_RULE_CODE);
        int descChanged = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET description = ?, updated_by = 'system' "
                        + "WHERE rule_code = ? AND deleted = 0 AND description = ?",
                PLT01_NEW_DESCRIPTION, DISTANCE_DECAY_RULE_CODE, PLT01_OLD_DESCRIPTION);
        log.info("已將 PLT_01 距離衰減收敛為分時段满分配置：{} 行（說明收敛 {} 行；score 保留舊滿分作 legacy 引擎兜底）", changed, descChanged);
    }

    /** 默认五时段满分 JSON（与前端 DEFAULT_DECAY_PERIOD_CONFIG 同口径） */
    private String buildDecayPeriodConfigJson() {
        String[][] periods = {{"breakfast", "早餐"}, {"lunch", "午餐"}, {"afternoonTea", "下午茶"}, {"dinner", "晚餐"}, {"lateNight", "宵夜"}};
        StringBuilder sb = new StringBuilder("{\"items\":[");
        for (int i = 0; i < periods.length; i++) {
            if (i > 0) sb.append(',');
            sb.append("{\"periodValue\":\"").append(periods[i][0])
                    .append("\",\"periodName\":\"").append(periods[i][1])
                    .append("\",\"score\":").append(PLT01_DEFAULT_MAX_SCORE).append('}');
        }
        return sb.append("]}").toString();
    }

    /**
     * 补列 decay_period_config（不吞异常）：不存在才 ADD COLUMN。
     * DDL 与 LegacyCoreContracts.organicScoreRuleContract 的 ColumnSpec 逐字一致；
     * ALTER 失败必须抛出，否则会被误记为已迁移。
     */
    private void ensureDecayPeriodConfigColumn() {
        if (decayPeriodConfigColumnReady()) return;
        jdbcTemplate.execute("ALTER TABLE `biz_organic_score_rule` ADD COLUMN `decay_period_config` TEXT DEFAULT NULL "
                + "COMMENT '距離衰減分時段滿分配置 JSON（[{periodValue,periodName,score}]，僅 PLT_01）'");
        log.info("已補列 biz_organic_score_rule.decay_period_config");
    }

    /** 列就绪探测：空结果集 query + 空回调（MySQL/H2 都成立；禁用 INFORMATION_SCHEMA+DATABASE() 与 queryForObject，见 time_period_config 先例注释） */
    private boolean decayPeriodConfigColumnReady() {
        try {
            jdbcTemplate.query("SELECT decay_period_config FROM biz_organic_score_rule WHERE 1 = 0", rs -> { });
            return true;
        } catch (DataAccessException e) {
            return false;
        }
    }

    /**
     * 后置校验：与 migrate 守卫同口径——只断言「不再有 decay_period_config IS NULL 的在用 PLT_01 行」
     * 与「不再残留旧内置说明」，不断言 JSON 内容或名称等于新值；未播种（查无该行）不算失败。
     */
    private void verifyPlt01DecayPeriod() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule"
                        + " WHERE rule_code = ? AND deleted = 0 AND decay_period_config IS NULL",
                Integer.class, DISTANCE_DECAY_RULE_CODE);
        if (remains != null && remains > 0) {
            throw new IllegalStateException("PLT_01 距離衰減仍有 " + remains + " 行未写入 decay_period_config，迁移未生效");
        }
        Integer oldDesc = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule"
                        + " WHERE rule_code = ? AND deleted = 0 AND description = ?",
                Integer.class, DISTANCE_DECAY_RULE_CODE, PLT01_OLD_DESCRIPTION);
        if (oldDesc != null && oldDesc > 0) {
            throw new IllegalStateException("PLT_01 距離衰減仍有 " + oldDesc + " 行残留舊內置說明，迁移未生效");
        }
    }

    /* ────────── Step 26: PLT_PRICE 全澳格價补种 ────────── */

    /**
     * 补种平台維度内置项 PLT_PRICE「全澳格價」并预填价格档位清单（至低／持平）。
     * 先确保 price_level_config 列存在（本 Runner 跑在 SchemaContractValidator 之前，新库首启契约还未自愈补列）；
     * 按 rule_code 幂等插入，已存在时不覆写（不顶掉运营改过的名称/分值/档位/启停）。
     */
    private void seedPriceLevelRule() {
        ensurePriceLevelConfigColumn();
        int inserted = jdbcTemplate.update(
                "INSERT INTO biz_organic_score_rule (rule_code, dimension, name, description, mode, score, "
                        + "price_level_config, status, builtin, sort_order, updated_by) "
                        + "SELECT ?, ?, ?, ?, ?, 0, ?, 1, 1, ?, 'system' FROM DUAL "
                        + "WHERE NOT EXISTS (SELECT 1 FROM biz_organic_score_rule WHERE rule_code = ?)",
                PLT_PRICE_RULE_CODE, DIMENSION_PLATFORM, PLT_PRICE_NAME, PLT_PRICE_DESCRIPTION,
                MODE_RULE_BONUS, buildPriceLevelConfigJson(), PLT_PRICE_SORT_ORDER, PLT_PRICE_RULE_CODE);
        log.info("已補種平台維度內置計分项 PLT_PRICE 全澳格價：{} 行（已存在则不覆写运营改动）", inserted);
    }

    /** 默认价格档位清单 JSON（至低 30 / 持平 10，与前端 DEFAULT_PRICE_LEVEL_SCORE_CONFIG 同口径） */
    private String buildPriceLevelConfigJson() {
        return "{\"items\":["
                + "{\"levelValue\":\"lowest\",\"levelName\":\"至低\",\"score\":30},"
                + "{\"levelValue\":\"parity\",\"levelName\":\"持平\",\"score\":10}"
                + "]}";
    }

    /**
     * 补列 price_level_config（不吞异常）：不存在才 ADD COLUMN。
     * DDL 与 LegacyCoreContracts.organicScoreRuleContract 的 ColumnSpec 逐字一致；ALTER 失败必须抛出。
     */
    private void ensurePriceLevelConfigColumn() {
        if (priceLevelConfigColumnReady()) return;
        jdbcTemplate.execute("ALTER TABLE `biz_organic_score_rule` ADD COLUMN `price_level_config` TEXT DEFAULT NULL "
                + "COMMENT '全澳格價分價格檔位計分配置 JSON（[{levelValue,levelName,score}]，僅 PLT_PRICE）'");
        log.info("已補列 biz_organic_score_rule.price_level_config");
    }

    /** 列就绪探测：空结果集 query + 空回调（MySQL/H2 都成立，见 time_period_config 先例注释） */
    private boolean priceLevelConfigColumnReady() {
        try {
            jdbcTemplate.query("SELECT price_level_config FROM biz_organic_score_rule WHERE 1 = 0", rs -> { });
            return true;
        } catch (DataAccessException e) {
            return false;
        }
    }

    /**
     * 后置校验：PLT_PRICE 必须有未删除的内置行且已预填 price_level_config。
     * 补种类迁移与多数迁移相反：插不进去就是没生效，必须让启动暴露并不记版本。
     */
    private void verifyPriceLevelSeeded() {
        Integer seeded = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule"
                        + " WHERE rule_code = ? AND deleted = 0 AND price_level_config IS NOT NULL",
                Integer.class, PLT_PRICE_RULE_CODE);
        if (seeded == null || seeded == 0) {
            throw new IllegalStateException("PLT_PRICE 全澳格價未补种成功或 price_level_config 未预填，界面开关与保存会报规则不存在");
        }
    }

    /* ────────── Step 27: COM_10 內置名稱二次收斂 ────────── */

    /**
     * 將仍為上一版內置名「金字招牌(廣告)」的 COM_10 行更名為「金字招牌」。
     * 以舊值本身作條件：命中 0 行說明已收斂或名稱已被管理員自定義，兩者均屬正常，不得無條件覆蓋。
     */
    private void renameCom10RuleV2() {
        int changed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET name = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'COM_10' AND name = ?",
                COM10_V2_NEW_NAME, COM10_V2_LEGACY_NAME);
        log.info("已更新 COM_10 計分項名稱「{}」→「{}」: {} 行", COM10_V2_LEGACY_NAME, COM10_V2_NEW_NAME, changed);
    }

    /** 後置校驗：查舊名稱殘留行數必須為 0（而非查新名稱存在），殘留說明 UPDATE 未打中，不記版本、下次啟動重試。 */
    private void verifyCom10RenamedV2() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = 'COM_10' AND name = ?",
                Integer.class, COM10_V2_LEGACY_NAME);
        if (remains != null && remains > 0) {
            throw new IllegalStateException("COM_10 計分項仍為舊名稱「" + COM10_V2_LEGACY_NAME + "」，二次更名未生效");
        }
    }

    /* ────────── Step 28: COM_POPULAR 人氣商家补种 ────────── */

    /**
     * 补种商業維度内置项 COM_POPULAR「人氣商家」。
     * 先確保 popular_skin_config 列存在（本 Runner 跑在 SchemaContractValidator 之前，新庫首啟契約還未自愈補列）；
     * 按 rule_code 冪等插入，已存在時不覆寫（不頂掉運營改過的名稱/說明/啟停）。
     * 格子分值清單預設留 NULL：未配置的格子不計分，由運營在界面配好後經 updateRule 落庫。
     */
    private void seedPopularSkinRule() {
        ensurePopularSkinConfigColumn();
        int inserted = jdbcTemplate.update(
                "INSERT INTO biz_organic_score_rule (rule_code, dimension, name, description, mode, score, "
                        + "status, builtin, sort_order, updated_by) "
                        + "SELECT ?, ?, ?, ?, ?, 0, 1, 1, ?, 'system' FROM DUAL "
                        + "WHERE NOT EXISTS (SELECT 1 FROM biz_organic_score_rule WHERE rule_code = ?)",
                COM_POPULAR_RULE_CODE, DIMENSION_COMMERCIAL, COM_POPULAR_NAME, COM_POPULAR_DESCRIPTION,
                MODE_RULE_BONUS, COM_POPULAR_SORT_ORDER, COM_POPULAR_RULE_CODE);
        log.info("已補種商業維度內置計分项 COM_POPULAR 人氣商家：{} 行（已存在则不覆写运营改动）", inserted);
    }

    /**
     * 补列 popular_skin_config（不吞异常）：不存在才 ADD COLUMN。
     * DDL 与 LegacyCoreContracts.organicScoreRuleContract 的 ColumnSpec 逐字一致；ALTER 失败必须抛出。
     */
    private void ensurePopularSkinConfigColumn() {
        if (popularSkinConfigColumnReady()) return;
        jdbcTemplate.execute("ALTER TABLE `biz_organic_score_rule` ADD COLUMN `popular_skin_config` TEXT DEFAULT NULL "
                + "COMMENT '人氣商家皮膚計分配置 JSON（[{displayMode,tier,score}]，僅 COM_POPULAR）'");
        log.info("已補列 biz_organic_score_rule.popular_skin_config");
    }

    /** 列就绪探测：空结果集 query + 空回调（MySQL/H2 都成立，见 time_period_config 先例注释） */
    private boolean popularSkinConfigColumnReady() {
        try {
            jdbcTemplate.query("SELECT popular_skin_config FROM biz_organic_score_rule WHERE 1 = 0", rs -> { });
            return true;
        } catch (DataAccessException e) {
            return false;
        }
    }

    /**
     * 后置校验：列必须就绪，且 COM_POPULAR 必须有未删除的内置行。
     * 补种类迁移插不进去就是没生效，必须让启动暴露并不记版本。
     */
    private void verifyPopularSkinSeeded() {
        if (!popularSkinConfigColumnReady()) {
            throw new IllegalStateException("biz_organic_score_rule.popular_skin_config 列未就绪，迁移未生效");
        }
        Integer seeded = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = ? AND deleted = 0",
                Integer.class, COM_POPULAR_RULE_CODE);
        if (seeded == null || seeded == 0) {
            throw new IllegalStateException("COM_POPULAR 人氣商家未补种成功，界面开关与保存会报规则不存在");
        }
    }

    /* ────────── Step 29: PLT_PRICE 編碼收编為 PLT_02 ────────── */

    /**
     * 將全澳格價計分項的語義編碼 PLT_PRICE 收编為數字編碼 PLT_02。
     * 先看舊編碼是否還在：不在即視為已收编或未播種，直接跳過（重跑冪等）；
     * 舊編碼仍在時再探測 PLT_02 是否已被其它計分項佔用（rule_code 唯一鍵，含邏輯刪除行）：
     * 被佔用則拋出讓啟動暴露，絕不覆蓋運營自建項。
     */
    private void renamePltPriceCode() {
        Integer legacy = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = ?",
                Integer.class, PLT_PRICE_RULE_CODE);
        if (legacy == null || legacy == 0) {
            log.info("未發現舊編碼「{}」，視為已收编或未播種，跳過", PLT_PRICE_RULE_CODE);
            return;
        }
        Integer occupied = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = ?",
                Integer.class, PLT_PRICE_NUMERIC_RULE_CODE);
        if (occupied != null && occupied > 0) {
            throw new IllegalStateException("編碼 " + PLT_PRICE_NUMERIC_RULE_CODE
                    + " 已被其它計分項佔用，PLT_PRICE 收编未執行（請先人工處理編碼衝突）");
        }
        int changed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET rule_code = ?, updated_by = 'system' WHERE rule_code = ?",
                PLT_PRICE_NUMERIC_RULE_CODE, PLT_PRICE_RULE_CODE);
        log.info("已將全澳格價計分項編碼「{}」收编為「{}」: {} 行",
                PLT_PRICE_RULE_CODE, PLT_PRICE_NUMERIC_RULE_CODE, changed);
    }

    /** 後置校驗：舊編碼不得殘留（與 migrate 守衛同口徑；未播種不算失敗）。 */
    private void verifyPltPriceCodeRenamed() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = ?",
                Integer.class, PLT_PRICE_RULE_CODE);
        if (remains != null && remains > 0) {
            throw new IllegalStateException("全澳格價計分項仍為舊編碼「" + PLT_PRICE_RULE_CODE + "」，收编未生效");
        }
    }

    /**
     * 把 PLT_03 收敛为「流量均衡」并逻辑删除 PLT_04。
     * 只在 traffic_balance_config IS NULL（尚未合并）时整行覆写，避免重放覆盖运营已配好的配置；
     * region_configs / blocked_merchants 置 NULL（旧区域格式与屏蔽名单不自动沿用），
     * stat_days / calc_cycle / calc_interval_hours 与默认 JSON 保持一致的每小时刷新口径。
     */
    private void migrateTrafficBalance() {
        String config = buildTrafficBalanceConfigJson();
        int merged = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET name = ?, description = ?, mode = ?, stat_days = ?, "
                        + "calc_cycle = 'SCHEDULED', calc_interval_hours = 1, region_configs = NULL, blocked_merchants = NULL, "
                        + "traffic_balance_config = ?, updated_by = 'system' "
                        + "WHERE rule_code = 'PLT_03' AND deleted = 0 AND traffic_balance_config IS NULL",
                TRAFFIC_BALANCE_NAME, TRAFFIC_BALANCE_DESCRIPTION, MODE_TIERED, TRAFFIC_BALANCE_DEFAULT_STAT_DAYS, config);
        int retired = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET deleted = 1, updated_by = 'system' "
                        + "WHERE rule_code = 'PLT_04' AND deleted = 0");
        log.info("已將 PLT_03 收斂為流量均衡：{} 行；邏輯刪除 PLT_04：{} 行", merged, retired);
    }

    /** 按默认配置生成 traffic_balance_config JSON（订单量门槛 null 待运营校准，分值建议 80/60/50/30）。 */
    private String buildTrafficBalanceConfigJson() {
        Map<String, Object> config = new LinkedHashMap<>();
        config.put("statDays", TRAFFIC_BALANCE_DEFAULT_STAT_DAYS);
        config.put("refreshMinutes", TRAFFIC_BALANCE_DEFAULT_REFRESH_MINUTES);
        config.put("orderTypes", List.of("DELIVERY", "PICKUP"));
        config.put("includeRefunded", false);
        config.put("excludedStoreCodes", List.of());
        Map<String, Object> regions = new LinkedHashMap<>();
        regions.put("MACAU", defaultTrafficBalanceBands());
        regions.put("TAIPA", defaultTrafficBalanceBands());
        config.put("regions", regions);
        try {
            return CONDITION_JSON.writeValueAsString(config);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("流量均衡默認配置序列化失敗", e);
        }
    }

    /** 默认梯度：订单量门槛留空（maxOrders=null）由运营按新口径校准，分值递减。 */
    private List<Map<String, Object>> defaultTrafficBalanceBands() {
        List<Map<String, Object>> bands = new ArrayList<>();
        for (int score : TRAFFIC_BALANCE_DEFAULT_SCORES) {
            Map<String, Object> band = new LinkedHashMap<>();
            band.put("maxOrders", null);
            band.put("score", score);
            bands.add(band);
        }
        return bands;
    }

    /**
     * 把 PLT_03 的「退款訂單是否計入」收斂為固定不計入。
     * <p>界面已刪掉開關並寫明不計入，但計分引擎消費的是庫裡 traffic_balance_config.includeRefunded：
     * 存量為 true 的行會讓界面口徑與實際計分不一致，必須收斂為 false（字段缺失時也顯式寫 false，不留歧義）。
     * <p>說明文案以舊內置值作條件更新，管理員自定義過的不頂；非法 JSON 不猜結構、不覆寫，只記錄。
     */
    private void excludeRefundedFromTrafficBalance() {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, description, traffic_balance_config FROM biz_organic_score_rule "
                        + "WHERE rule_code = 'PLT_03' AND deleted = 0");
        for (Map<String, Object> row : rows) {
            Object id = row.get("id");
            int described = jdbcTemplate.update(
                    "UPDATE biz_organic_score_rule SET description = ?, updated_by = 'system' "
                            + "WHERE id = ? AND description = ?",
                    TRAFFIC_BALANCE_REFUND_EXCLUDED_DESCRIPTION, id, TRAFFIC_BALANCE_DESCRIPTION);
            Object raw = row.get("traffic_balance_config");
            String json = raw == null ? null : String.valueOf(raw);
            if (json == null || json.isBlank() || "null".equals(json)) {
                log.info("PLT_03 無 traffic_balance_config，僅收斂說明：{} 行", described);
                continue;
            }
            Map<String, Object> config;
            try {
                config = CONDITION_JSON.readValue(json, new TypeReference<Map<String, Object>>() { });
            } catch (JsonProcessingException e) {
                log.warn("PLT_03 traffic_balance_config 不是合法 JSON 物件，跳過退款收斂：{}", json);
                continue;
            }
            if (Boolean.FALSE.equals(config.get("includeRefunded"))) {
                continue;
            }
            config.put("includeRefunded", false);
            try {
                jdbcTemplate.update(
                        "UPDATE biz_organic_score_rule SET traffic_balance_config = ?, updated_by = 'system' WHERE id = ?",
                        CONDITION_JSON.writeValueAsString(config), id);
            } catch (JsonProcessingException e) {
                throw new IllegalStateException("PLT_03 traffic_balance_config 序列化失敗", e);
            }
            log.info("已將 PLT_03 的 includeRefunded 收斂為 false（id={}）", id);
        }
    }

    /**
     * 後置校驗：只斷言「不得殘留舊口徑標記」——includeRefunded 不得為 true、說明不得仍是舊內置文案；
     * 未播種（查無該行）不算失敗；非法 JSON 與 migrate 同樣跳過，不讓校驗永久失敗（否則版本行不落庫、每次啟動重放）。
     */
    private void verifyRefundedExcluded() {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, description, traffic_balance_config FROM biz_organic_score_rule "
                        + "WHERE rule_code = 'PLT_03' AND deleted = 0");
        for (Map<String, Object> row : rows) {
            if (TRAFFIC_BALANCE_DESCRIPTION.equals(row.get("description"))) {
                throw new IllegalStateException("PLT_03 說明仍為舊內置文案（退款是否計入可配），收斂未生效");
            }
            Object raw = row.get("traffic_balance_config");
            String json = raw == null ? null : String.valueOf(raw);
            if (json == null || json.isBlank() || "null".equals(json)) {
                continue;
            }
            Map<String, Object> config;
            try {
                config = CONDITION_JSON.readValue(json, new TypeReference<Map<String, Object>>() { });
            } catch (JsonProcessingException e) {
                log.warn("PLT_03 traffic_balance_config 不是合法 JSON 物件，校驗跳過該行：{}", json);
                continue;
            }
            if (Boolean.TRUE.equals(config.get("includeRefunded"))) {
                throw new IllegalStateException("PLT_03 仍殘留 includeRefunded=true，退款訂單固定不計入未生效");
            }
        }
    }

    /**
     * 后置校验：PLT_03 若存在必须已写入 traffic_balance_config（非空非 'null'）；PLT_04 不得有未删除残留行。
     * PLT_03 不存在不算失败（未播种环境由前端默认配置兜底）。
     */
    private void verifyTrafficBalance() {
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT traffic_balance_config FROM biz_organic_score_rule WHERE rule_code = 'PLT_03' AND deleted = 0")) {
            Object cfg = row.get("traffic_balance_config");
            if (cfg == null || "null".equals(String.valueOf(cfg)) || String.valueOf(cfg).isBlank()) {
                throw new IllegalStateException("PLT_03 未寫入 traffic_balance_config，流量均衡遷移未生效");
            }
        }
        Integer plt04 = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = 'PLT_04' AND deleted = 0", Integer.class);
        if (plt04 != null && plt04 > 0) {
            throw new IllegalStateException("PLT_04 訂單過熱調控仍有未刪除殘留行，下架未生效");
        }
    }

    /**
     * 补种两个内置计分项：店鋪維度 STB_LABEL（門店標籤）与商業維度 COM_SLOT（時段推薦）。
     * <p>
     * 按 rule_code 幂等插入：已存在（含 deleted=1）就一行不动，因此重跑零副作用，
     * 也不会覆盖运营改过的名称/分值/启停。不擅自复活管理员删掉的行——真有那种场景
     * 由后置校验报错暴露，人工确认后再决定是恢复还是登记下架。
     * <p>
     * 只写建表即有的列：store_label_config 由 SchemaContractValidator（排在本 Runner 之后）自愈补列，
     * 首启写入会报 Unknown column；标签分值清单以 NULL 起步，界面按空清单兜底，运营配好后经 updateRule 落库。
     */
    private void seedStoreLabelAndTimeSlotRules() {
        int label = insertBuiltinRuleIfAbsent(STB_LABEL_RULE_CODE, DIMENSION_STORE, STB_LABEL_NAME, STB_LABEL_DESCRIPTION,
                MODE_RULE_BONUS, 0, null, STB_LABEL_SORT_ORDER);
        int slot = insertBuiltinRuleIfAbsent(COM_SLOT_RULE_CODE, DIMENSION_COMMERCIAL, COM_SLOT_NAME, COM_SLOT_DESCRIPTION,
                MODE_RULE_BONUS, COM_SLOT_DEFAULT_SCORE, COM_SLOT_PREREQUISITE, COM_SLOT_SORT_ORDER);
        log.info("已補種內置計分项：STB_LABEL 門店標籤 {} 行，COM_SLOT 時段推薦 {} 行", label, slot);
    }

    /** 按 rule_code 幂等插入内置计分项（status=1 啟用、builtin=1）；已存在时返回 0 行，不做任何覆写。 */
    private int insertBuiltinRuleIfAbsent(String ruleCode, int dimension, String name, String description,
                                          int mode, int score, String prerequisites, int sortOrder) {
        return jdbcTemplate.update(
                "INSERT INTO biz_organic_score_rule (rule_code, dimension, name, description, mode, score, "
                        + "prerequisites, status, builtin, sort_order, updated_by) "
                        + "SELECT ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, 'system' FROM DUAL "
                        + "WHERE NOT EXISTS (SELECT 1 FROM biz_organic_score_rule WHERE rule_code = ?)",
                ruleCode, dimension, name, description, mode, score, prerequisites, sortOrder, ruleCode);
    }

    /**
     * 后置校验：两个编码都必须有未删除的内置行。
     * 与多数迁移「未播种不算失败」相反：本步就是补种，插不进去就是没生效，必须让启动暴露并不记版本。
     */
    private void verifyStoreLabelAndTimeSlotSeeded() {
        for (String ruleCode : List.of(STB_LABEL_RULE_CODE, COM_SLOT_RULE_CODE)) {
            Integer seeded = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = ? AND deleted = 0",
                    Integer.class, ruleCode);
            if (seeded == null || seeded == 0) {
                throw new IllegalStateException("内置计分项 " + ruleCode + " 未补种成功，界面开关与保存会报规则不存在");
            }
        }
    }

    /**
     * 把店鋪維度两个语义编码的内置项收编为数字编码：STB_LABEL → STB_04、STB_ACT → STB_09。
     * <p>
     * 目标编码在库里被**已下架的残留行**占着（STB_04 店鋪標籤-金牌、STB_09 超時接單，均 deleted=1），
     * 而 rule_code 上有唯一键 uk_rule_code，因此先把残留行改挂到 *_RETIRED 让出编码，再把在用行改名。
     * 残留行只改编码不改内容也不改 deleted 标记，历史配置仍可回滚。
     * <p>
     * 若目标编码仍被**未删除**的行占用（运营自建项撞上同一序号），绝不动运营数据：直接抛异常，
     * 本步不记版本、下次启动重试，由人工确认占用行后再放行。
     * <p>
     * 源编码不存在时整对跳过（幂等重跑零副作用，不会把自己刚改好的行再当成残留扫走）。
     */
    private void renameStbCodesToNumeric() {
        renameBuiltinRuleCode(LEGACY_STB_LABEL_CODE, STORE_LABEL_TARGET_CODE);
        renameBuiltinRuleCode(LEGACY_STB_ACT_CODE, STORE_ACTIVITY_TARGET_CODE);
    }

    /** 单对编码改名：先让已下架残留行让位，再将在用行改到目标编码；源编码不存在时不做任何事。 */
    private void renameBuiltinRuleCode(String from, String to) {
        Integer source = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = ?", Integer.class, from);
        if (source == null || source == 0) {
            log.info("内置计分项编码 {} 已不存在，跳过改名 → {}", from, to);
            return;
        }
        int moved = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET rule_code = ?, updated_by = 'system' "
                        + "WHERE rule_code = ? AND deleted = 1",
                to + RETIRED_CODE_SUFFIX, to);
        Integer blocked = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = ? AND deleted = 0",
                Integer.class, to);
        if (blocked != null && blocked > 0) {
            throw new IllegalStateException("目标编码 " + to + " 已被未删除的计分项占用（可能为运营自建项），"
                    + "内置项 " + from + " 改名已中止；请人工处置占用行后重启重试");
        }
        int renamed = jdbcTemplate.update(
                "UPDATE biz_organic_score_rule SET rule_code = ?, updated_by = 'system' WHERE rule_code = ?",
                to, from);
        log.info("已將內置计分项编码 {} → {}：{} 行（下架残留让位 {} 行）", from, to, renamed, moved);
    }

    /**
     * 后置校验：旧语义编码不得有任何残留行（不论启停），且两个目标编码都必须有行。
     * 任一不满即说明改名未打中，必须让启动暴露并不记版本；但目标行被运营后续停用/删除不算失败（那是业务决定）。
     */
    private void verifyStbCodesRenamed() {
        Integer remains = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code IN (?, ?)",
                Integer.class, LEGACY_STB_LABEL_CODE, LEGACY_STB_ACT_CODE);
        if (remains != null && remains > 0) {
            throw new IllegalStateException("旧语义编码 STB_LABEL / STB_ACT 仍有 " + remains + " 行未收编");
        }
        for (String code : List.of(STORE_LABEL_TARGET_CODE, STORE_ACTIVITY_TARGET_CODE)) {
            Integer present = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = ?", Integer.class, code);
            if (present == null || present == 0) {
                throw new IllegalStateException("内置计分项 " + code + " 不存在，编码收编未生效");
            }
        }
    }

    /** 解析 condition_items；内容非法时抛出，避免把坏数据当成就绪 */
    private List<Map<String, Object>> parseConditionItems(Object raw) {
        if (raw == null) {
            return null;
        }
        String json = String.valueOf(raw);
        // MySQL JSON 列可能存字符串 "null"，不能当成有效数组
        if (json.isBlank() || "null".equals(json)) {
            return null;
        }
        try {
            return CONDITION_JSON.readValue(json, new TypeReference<List<Map<String, Object>>>() { });
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("condition_items 不是合法 JSON 數組: " + json, e);
        }
    }

    private void writeConditionItems(Object id, List<Map<String, Object>> items) {
        try {
            jdbcTemplate.update(
                    "UPDATE biz_organic_score_rule SET condition_items = ?, updated_by = 'system' WHERE id = ?",
                    CONDITION_JSON.writeValueAsString(items), id);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("condition_items 序列化失敗", e);
        }
    }

    /** 在版本化 lambda 内执行脚本, 将受检异常转为运行时异常 */
    private void runSqlScript(String scriptName) {
        try {
            executeSqlScript(scriptName);
        } catch (java.io.IOException e) {
            throw new IllegalStateException("读取初始化脚本失败: " + scriptName, e);
        }
    }

    /**
     * 检测是否存在旧格式规则数据（旧编码 STO_* / 临时编码 *TMP* / 已废弃编码）。
     * 新格式种子不含这些编码，命中任一即说明库尚未完成编码规范化迁移。
     * 检测异常时保守返回 false，避免误删管理员已配置的规则。
     */
    private boolean hasLegacyOrganicRules() {
        try {
            Integer count = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code LIKE 'STO\\_%'"
                            + " OR rule_code LIKE '%TMP%'"
                            + " OR rule_code IN ('STB_10','STB_11','STB_12','PLT_02','PLT_05','PLT_06','COM_08','COM_11')",
                    Integer.class);
            return count != null && count > 0;
        } catch (Exception e) {
            log.warn("检测自然流量旧格式数据失败，跳过迁移脚本: {}", e.getMessage());
            return false;
        }
    }

    /** 幂等添加缺失的数据库列 */
    private void migrateColumns() {
        for (Map.Entry<String, String> entry : NEW_COLUMNS.entrySet()) {
            String col = entry.getKey();
            String def = entry.getValue();
            try {
                Integer count = jdbcTemplate.queryForObject(
                        "SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS " +
                        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'biz_organic_score_rule' AND COLUMN_NAME = ?",
                        Integer.class, col);
                if (count != null && count == 0) {
                    jdbcTemplate.execute("ALTER TABLE `biz_organic_score_rule` ADD COLUMN `" + col + "` " + def);
                    log.info("已添加 biz_organic_score_rule.{} 列", col);
                }
            } catch (Exception e) {
                log.warn("添加列 {} 时出错: {}", col, e.getMessage());
            }
        }
    }

    /** 执行初始化脚本（去除行注释后按分号逐条执行，CREATE TABLE IF NOT EXISTS + INSERT 幂等） */
    private void executeSqlScript(String scriptName) throws java.io.IOException {
        ClassPathResource resource = new ClassPathResource(scriptName);
        if (!resource.exists()) {
            log.warn("未找到 {}，跳过自然流量评分初始化", scriptName);
            return;
        }
        try (InputStream is = resource.getInputStream()) {
            String raw = StreamUtils.copyToString(is, StandardCharsets.UTF_8);
            // 去除行注释（-- 开头）
            String noComment = raw.replaceAll("(?m)^\\s*--.*$", "");
            // 按分号分割并逐条执行
            for (String stmt : noComment.split(";")) {
                String trimmed = stmt.trim();
                if (!trimmed.isEmpty()) {
                    jdbcTemplate.execute(trimmed);
                }
            }
            log.info("已执行 {} 初始化自然流量评分配置表", scriptName);
        }
    }
}
