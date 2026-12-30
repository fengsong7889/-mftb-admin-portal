package com.mftb.admin.config;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.constant.BuiltinAccounts;
import com.mftb.admin.dto.MenuPermissionDTO;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.SysUserMapper;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.service.PermissionService;
import com.mftb.admin.util.JsonUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 数据初始化器: 启动时自动执行字段迁移与内置账号迁移, 并将 SQL 中的占位密码重置为正确的 BCrypt 加密值
 * <p>
 * 员工登录账号统一为工号, 工号按 MF 前缀自增(MF00001 起);
 * 内置系统管理员为独立系统账号 {@link BuiltinAccounts#ADMIN_USERNAME}(非工号, 不占员工序列),
 * 初始密码见部署交付物, 不写入代码注释
 */
@Slf4j
@Component
@Order(5)
@RequiredArgsConstructor
public class DataInitializer implements CommandLineRunner {

    private final SysUserMapper sysUserMapper;
    private final PasswordEncoder passwordEncoder;
    private final JdbcTemplate jdbcTemplate;
    private final SchemaVersionTracker versionTracker;
    private final PermissionService permissionService;

    /* ──────────────────────────────────────────────────────────
     *  产品版本号 (Semantic Versioning: major.minor.patch)
     *  — 与 pom.xml / package.json / sys_config(product_version) 保持同步
     *  — major: 不兼容的重大变更    — minor: 向下兼容的功能新增
     *  — patch: 向下兼容的问题修复
     * ────────────────────────────────────────────────────────── */
    public static final String PRODUCT_VERSION = "1.0.0";

    /**
     * 内置账号引导口令的**环境变量来源**: 设置后优先使用(生产与对外部署应显式设置)。
     * 未设置时不再回退到任何硬编码值, 而是随机生成并落盘, 见 {@link #resolveBootstrapPassword()}。
     */
    @Value("${security.admin-bootstrap-password:}")
    private String configuredBootstrapPassword;

    /** 随机引导口令的默认落盘位置: 位于已 gitignore 的 {@code .local/} 下, 权限 600, 供本地/新库首登读取 */
    private static final String BOOTSTRAP_PASSWORD_FILE = ".local/admin-bootstrap-password.txt";

    /**
     * 实际使用的落盘路径。抽成字段是为了可测: 单元测试必须指向临时目录,
     * 否则每跑一次测试, 工作区里就会多出一个带真实凭据的文件（测试不应给仓库产生副作用）。
     */
    private String bootstrapPasswordFilePath = BOOTSTRAP_PASSWORD_FILE;

    /** 落盘文件里的键名前缀, 兼作「这是我们写的文件」的识别标记 */
    private static final String BOOTSTRAP_PASSWORD_FILE_KEY = "ADMIN_BOOTSTRAP_PASSWORD=";

    /** 引导口令字符集与长度: 20 位字母数字 ≈ 119 bit 熵, 满足离线攻击下的口令强度要求 */
    private static final String BOOTSTRAP_ALPHABET =
            "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    private static final int BOOTSTRAP_PASSWORD_LENGTH = 20;

    /** 本进程已解析出的引导口令: 两处写入必须同值, 否则后一次会把管理员密码覆盖成无人可知的新值 */
    private volatile String resolvedBootstrapPassword;

    /** 内置账号迁移的 updated_by 签名, 便于事后区分「系统迁移改动」与「人工改动」 */
    private static final String BUILTIN_ADMIN_OPERATOR = "system-builtin-admin";

    /** 结构迁移版本: 建表/补列等一次性 schema 变更, 变更时递增 minor 版本号 */
    // v5.0: 重跑幂等补列（修复存量库 ai_dept_auth_group 缺 description 列的漂移）
    // v6.0: OA 中心表自动创建（biz_oa_process / biz_oa_request / biz_oa_approval_task + 种子数据）
    // v7.0: biz_oa_request 扩展审批中心字段（集团/品牌/三级审批详情）
    private static final String V_SCHEMA = "core:schema-v10";
    /** 菜单种子版本：新增/调整种子菜单或英文名时递增 minor 版本号，无需全量重跑其他迁移 */
    // v11: 「工具注册中心」更名为「AI 操作授权」，menu_key 由 ai_tool_registry 迁移为 ai-operation-auth
    //      （seedSystemMenus 会先删除所有含 ai 的旧菜单及授权关联再重建，旧 key 自动清理）
    // v12: 新增「MCP 服务」菜单；ai-access-request 并入主种子
    //      （独立初始化器种的 AI 菜单会被本类的 '%ai%' 清理误删且 applyOnce 不会重跑，必须并入主种子）
    // v13: 「模型信息」更名为「模型接入」
    // v14: 新增「对话审计」菜单
    // v15: 新增「OA中心」一级菜单，「流程配置」从「系统配置」迁移至「OA中心」
    // v16: 设置 OA 中心图标，修正 permission/system-config 排序
    // v17: OA中心新增「流程中心」二级菜单
    // v19: 「员工AI权额总览」更名为「员工AI权额管理」
    // v20: 修正顶级菜单排序（团购管理=7, 智能中心AI=8, OA中心=12）及图标
    // v21: 对齐开发环境顶级菜单顺序（智能中心AI=7, 团购管理=8, OA中心=10, 权限管理=11, 系统配置=12）
    // v22: OA中心子菜单排序修正：流程中心=1, 流程事项=2, 流程配置=3
    // v23: 物资管理 4 个子菜单（asset-add/claim/transfer/return）合并到「资产台账」作为其行/顶部操作；
    //      自动清理已被合并的孤立菜单 + 对齐子菜单排序与图标
    // v24: EAM 完整菜单树（19 个子菜单：看板/台账/基础数据/采购/领用/归还/调拨/维修/赔付/报废/历史/盘点/报表）
    // v25: 「存放位置」更名为「仓库维护」
    // v26: 采购申请/采购订单菜单迁移至 OA 中心，移除物资管理下的采购菜单
    // v27: 种子数据不再覆盖用户在「菜单配置」中自定义的菜单名称（仅修复占位数据名称）
    // v28: 移除 merchant-order-manage（订单管理）菜单——所有订单入口统一至广告类型卡片上的「查看订单」按钮
    // v30: 「集团人事」更名为「集团人事(HR)」；「物资管理」更名为「资产管理(EAM)」
    //      seedSystemMenus 对已存在菜单不再覆盖 sort_order / name（占位除外），
    //      但 parent_id 始终与种子结构保持一致，防止前端 bug 或数据库异常导致层级错乱
        // v32: 「员工AI权额管理」调整；基础配置子菜单统一「XX库」命名（资产分类库/所属品牌产品库/产品参数库）
    // v35: 强制修正基础配置子菜单名称与图标（数据库重置/旧脚本未执行时自动恢复）
    // v36: 新增「资产标签」菜单（基础配置下第 5 个三级菜单）
    // v37: 新增「供應商管理」二级直达菜单（asset-management 下）
    // v38: 供應商管理与基礎配置菜单排序互换（supplier=5, basic=6）
    // v39: 新增「多語言管理」一级菜单（i18n-center）及 5 个子菜单；修复 '%ai%' 误删 i18n-* 菜单
    // v40: 菜单真值统一——菜单默认名/层级/排序以「当前数据库实际展示」为基准反向对齐种子：
    //      物資管理(原種子「資產管理(EAM)」)/資產運營(原「資產管理」)/採購執行(原「採購訂單」)，
    //      AI 与耗材菜单名转繁体，清理重复空目录（eam-master-data/eam-procurement）与 sort 冲突
    // v41: 物資管理菜單重組——合併「維護與處置」進「資產運營」；
    //      新建「採購與供應」分組整合採購鏈（採購執行+驗收入庫+供應商管理）；
    //      「基礎配置」改名「基礎數據」；耗材管理排序提前至 sort=2
    // v44: 規則配置拆分——新增「規則中心」目录(rule-center) + 廣告銷售/贈送管理/系統安全/算法配置/編號生成 5 個子菜單，
    //      舊 rule-config 保留並改名「規則總覽」；将存量 rule-config 角色/部门 授权笛卡尔复制到新子菜單与 asset-basic。
    // v45: 退役「拆分系统前的一级包装目录」——12 个壳菜单不再种子化，其子菜单直接挂顶级（见 RETIRED_SYSTEM_WRAPPERS）。
    // v47: 門店管理拆分——store-list 保留为目录，新增「外賣到家」(store-delivery)／「團購到店」(store-groupbuy) 两个二级菜单；
    //      存量 store-list 角色/部门授权笛卡尔复制到两个子菜单，store-list 由 type=2 修正为目录（种子只对新建菜单写 type）。
    // v48: 店鋪隨心推改為父目錄 +「門店推廣／推廣經營」兩個二級菜單；廣告銷售更名為廣告代投。
    // v49: 「推廣經營」概覽退役，二級菜單更名為「推廣金與贈送明細」並收斂到 /promotion-sales-config/credits；
    //      額度與經營水平指標遷到門店推廣頂部指標模塊。存量庫由 core:seller-promotion-ia-v3 收斂（保留菜單 ID 與授權）。
    // v50: 明細拆兩菜單——insights 更名「推廣金明細」（集團+品牌錢包），新增「贈送明細」(promotion-sales-gift,
    //      /promotion-sales-config/gift-ledger，門店維度）。存量庫由 core:seller-promotion-ia-v4 收斂（授權複製不斷權）。
    private static final String V_MENU_SEED = "core:menu-seed-v50";

    /** 「商家推廣工具 > 推薦算法詞庫」定版菜单名（345 初改、349 调整词序）：种子、存量迁移、后置校验必须同源 */
    private static final String MENU_ALGO_WORD_LIBRARY_NAME = "推薦算法詞庫";
    private static final String MENU_ALGO_WORD_LIBRARY_NAME_EN = "Recommendation Algorithm Library";
    /** 345 后的历史默认名，只用于 349 迁移守卫与校验，不得拿来做业务判定 */
    private static final String MENU_WORD_LIBRARY_RENAMED_NAME = "算法推薦詞庫";
    private static final String MENU_WORD_LIBRARY_RENAMED_NAME_EN = "Algorithm Recommendation Library";
    /** 345 前的历史默认名，只用于迁移守卫与校验，不得拿来做业务判定 */
    private static final String MENU_WORD_LIBRARY_OLD_NAME = "詞庫管理";
    private static final String MENU_WORD_LIBRARY_OLD_NAME_EN = "Word Library";

    /** 「到店業務(團購)」定版菜单名（354）：种子、存量迁移、后置校验同源 */
    private static final String MENU_GROUP_PURCHASE_NAME = "到店業務(團購)";
    private static final String MENU_GROUP_PURCHASE_NAME_EN = "In-Store Business (Group Buy)";
    private static final String MENU_GROUP_PURCHASE_OLD_NAME = "團購管理";
    private static final String MENU_GROUP_PURCHASE_OLD_NAME_EN = "Group Purchase";
    /** 「商品管理」定版菜单名（354）：种子、存量迁移、后置校验同源 */
    private static final String MENU_FLASH_SALE_REGISTER_NAME = "商品管理";
    private static final String MENU_FLASH_SALE_REGISTER_NAME_EN = "Product Management";
    private static final String MENU_FLASH_SALE_REGISTER_OLD_NAME = "秒殺商品登記";
    private static final String MENU_FLASH_SALE_REGISTER_OLD_NAME_EN = "Flash Sale Register";

    /** 「商家推廣工具 > 廣告銷售」定版菜单名（420 由「廣告代投」更名）：存量迁移与后置校验必须同源 */
    private static final String MENU_AD_SALES_NAME = "廣告投放";
    private static final String MENU_AD_SALES_NAME_EN = "Ad Placement";
    /** 414 后的历史默认名，只用于迁移守卫与校验，不得拿来做业务判定 */
    private static final String MENU_AD_SALES_RENAMED_NAME = "廣告代投";
    /** 414 前的历史默认名，只用于迁移守卫与校验，不得拿来做业务判定 */
    private static final String MENU_AD_SALES_OLD_NAME = "廣告銷售";
    private static final String MENU_AD_SALES_OLD_NAME_EN = "Ad Sales";
    /** 「規則中心 > 廣告銷售規則」定版菜单名（随 ad-sales 同步更名）：迁移与后置校验同源 */
    private static final String MENU_RULE_AD_SALES_NAME = "廣告投放規則";
    private static final String MENU_RULE_AD_SALES_NAME_EN = "Ad Placement Rules";
    /** 更名前的历史默认名，只用于迁移守卫与校验，不得拿来做业务判定 */
    private static final String MENU_RULE_AD_SALES_OLD_NAME = "廣告銷售規則";
    private static final String MENU_RULE_AD_SALES_OLD_NAME_EN = "Ad Sales Rules";
    /** 门户广告系统说明的旧默认文案（代码侧真源是 Portal 常量，不走语言包镜像，只能在库里对齐） */
    private static final String SYSTEM_ADS_DESC_LEGACY = "廣告銷售、商家推廣、推廣通與團購秒殺";
    private static final String SYSTEM_ADS_DESC_NAME = "廣告投放、商家推廣、推廣通與團購秒殺";
    private static final String SYSTEM_ADS_DESC_NAME_EN = "Ad placement, merchant promotion and group deals";
    private static final String SYSTEM_ADS_DESC_NAME_ZH_CN = "广告投放、商家推广、推广通与团购秒杀";
    /** 不在前端静态镜像里的机翻语言：菜单改名后旧值只能删除，界面按 fallbackLng 退回英文，机翻批次按新名重做 */
    private static final String[] MACHINE_TRANSLATED_LANGS = {"ja", "ko", "ru"};
    
    /**
     * 已退役的一级包装目录（拆分业务系统前的壳）。
     * <p>系统视图上线后侧边栏与导航剪枝完全按 {@code sys_menu.system_code} 裁剪，这层壳
     * 没有任何运行时职责；以前靠前端 Sidebar 的 SYSTEM_WRAPPER_KEYS 硬编码展平来掩盖，
     * 导致「菜单配置」里能看到、进入系统却看不到的幽灵一级目录。现统一物理删除，
     * 子菜单提升为一级，侧边栏展示顺序不变。
     */
    private static final List<String> RETIRED_SYSTEM_WRAPPERS = List.of(
            "merchant_group", "promotion_tool", "seller-center", "search", "finance",
            "ai-assistant", "hr", "asset-management", "oa-center", "permission",
            "system-config", "i18n-center");

    @Override
    public void run(String... args) {
        // 一次性迁移按版本执行, 已执行的步骤重启时直接跳过 (启动提速);
        // 菜单种子独立版本: 菜单改动只需递增 V_MENU_SEED, 不影响其他迁移
        versionTracker.applyOnce(V_SCHEMA, this::migrateSchema);
        // EAM 仓库位置省/市/区字段补列 (140 脚本等效, 每次启动幂等检查, 不受 V_SCHEMA 版本门控)
        migrateEamLocationColumns();
        // EAM 采购/入库/资产台账/配件配置表自动创建 (117/141/142/143 脚本等效, 每次启动幂等检查)
        migrateEamPurchaseInboundTables();
        // 149: 公司品牌配置表（sys_company_brand）——品牌编码/标签从后端表动态加载
        migrateCompanyBrandTable();
        // 150: 领用管理——签名、归还及事件闭环表自动创建
        migrateEamClaimTables();
        // 154: 资产标签模板 + 绑定关系表自动创建
        migrateEamAssetTagTables();
        // 158: 交接单增加 receiver_type 列（每次启动幂等检查, 不受 V_SCHEMA 版本门控）
        migrateEamHandoverReceiverType();
        // 164: 员工费用信息表自动创建 (收入项/扣除项/薪资配置, 每次启动幂等检查, 不受 V_SCHEMA 版本门控)
        migrateEmployeeSalaryTables();
        // 163: 钉钉企业内部应用——sys_user.dingtalk_user_id 补列 + 应用配置种子
        //      (163 脚本等效, 每次启动幂等检查, 不受 V_SCHEMA 版本门控;
        //       必须位于任何 sys_user 查询之前, 否则启动期 Runner 查询报 Unknown column 导致启动失败重启循环)
        migrateDingTalkAppSignature();
        // 236: 企业门户「我的常用」持久化列 sys_user.portal_favorites。
        //      紧随钉钉补列之后、任何 sys_user 查询之前：SysUser 实体已带该字段，
        //      MyBatis-Plus 生成的显式列清单会 SELECT 它，缺列会让全部用户查询报错。
        //      必须用独立版本键：core:schema-v10 已落库的环境不会重跑 migrateSchema()。
        versionTracker.applyOnce("core:portal-favorites-v1",
                this::migratePortalFavoritesColumn, this::verifyPortalFavoritesColumn);
        // 254: AI 助手偏好设置持久化列 sys_user.ai_settings。
        //      与 portal_favorites 同一模式：SysUser 实体已带该字段，
        //      MyBatis-Plus 生成的显式列清单会 SELECT 它，缺列会让全部用户查询报错。
        //      必须用独立版本键，不可复用 core:schema-v10。
        versionTracker.applyOnce("core:ai-settings-v1",
                this::migrateAiSettingsColumn, this::verifyAiSettingsColumn);
        // 255: 产研交付个人工作台布局持久化列 sys_user.workbench_layout。
        //      与 ai_settings 同一模式：SysUser 实体已带该字段，
        //      MyBatis-Plus 生成的显式列清单会 SELECT 它，缺列会让全部用户查询报错。
        versionTracker.applyOnce("core:workbench-layout-v1",
                this::migrateWorkbenchLayoutColumn, this::verifyWorkbenchLayoutColumn);
        // 391: 商家端 APP 会话列 sys_user.active_app_token（后台与 APP 可同时在线，2026-12-15 用户定版）。
        //      与 workbench_layout 同一陷阱：SysUser 实体已带该字段，MyBatis-Plus 生成的显式列清单会 SELECT 它，
        //      缺列会让全部用户查询报错，故必须位于任何 sys_user 查询之前。
        versionTracker.applyOnce("core:app-token-v1",
                this::migrateAppTokenColumn, this::verifyAppTokenColumn);
        // 392: 数据授权门店粒度表 sys_data_authorization_store（店鋪随心推：员工只能看到和操作被授权的门店）。
        //      独立版本键：存量环境不会重跑 migrateSchema()；建表幂等 + 后置校验表存在才记版本。
        //      与 sys_data_authorization 并列而非加列，避免污染集团授权的唯一键语义。
        versionTracker.applyOnce("iam:data-auth-store-v1",
                this::createDataAuthorizationStoreTable, this::verifyDataAuthorizationStoreTable);
        // 246: sys_role.self_service_requestable——門戶「系統權限申請」参考角色目录的开放开关。
        //      与 portal_favorites 同一陷阱：SysRole 实体已带该字段，MyBatis-Plus 生成的显式列清单
        //      会 SELECT 它，故必须位于任何 sys_role 实体查询之前，否则启动期报 Unknown column。
        //      默认 0（不开放）：存量角色一律不进自助目录，需管理员逐个打开并补写业务说明。
        versionTracker.applyOnce("iam:role-self-service-v1",
                this::migrateRoleSelfServiceColumn, this::verifyRoleSelfServiceColumn);
        // 378: sys_role.role_scope——集團權限入口复用 sys_role 的作用域标记。
        //      同一陷阱：SysRole 实体已带该字段，MyBatis-Plus 生成的显式列清单会 SELECT 它，
        //      故必须紧跟在 role-self-service 之后、任何 sys_role 实体查询之前。
        //      默认 1（平台角色）：存量角色一律不被商家中台入口接管，否则一次加列就开放了提权面。
        versionTracker.applyOnce("iam:merchant-role-scope-v1.0",
                this::migrateMerchantRoleScope, this::verifyMerchantRoleScope);
        // 批次6 第一步：集團權限的可授系统面从 merchant 扩到白名单（含 seller），
        // 商家經營菜单必须同时有可授动作集，否则非 admin 只能拿到 view，商家登录后实际无法使用。
        versionTracker.applyOnce("iam:merchant-role-grant-scope-v1", this::backfillSellerMenuActions,
                this::verifySellerMenuActions);
        // 批次6 第二步 S1：可授系统面改为外賣/團購/超市/商家經營四个，商家中台移出；
        // 存量集团角色上的 merchant 授权与准入必须清掉，否则商家员工能进平台侧主数据页。
        versionTracker.applyOnce("iam:merchant-role-grant-scope-v2", this::migrateMerchantGrantScopeV2,
                this::verifyMerchantGrantScopeV2);
        // 2026-12-14 用户定版：员工账号只登录商家經營，可授面由四个系统收敛为 seller 一个。
        versionTracker.applyOnce("iam:merchant-role-grant-scope-v3", this::migrateMerchantGrantScopeV3,
                this::verifyMerchantGrantScopeV3);
        // 批次6 第二步 S2：「集團權限(運營主管)」降为目录「商家權限配置」，拆出授权中心与角色管理两个页面。
        // 平台侧已有「角色管理/授權中心/數據授權」，商家侧同名会被误认为重复功能，因此统一加「商家」前缀。
        versionTracker.applyOnce("iam:merchant-perm-menus-v1", this::seedMerchantPermMenus,
                this::verifyMerchantPermMenus);
        // 商家权限配置第三个子菜单「商家數據授權」（S4）：角色 → 集团 → 门店。
        //      依赖 392 门店授权表与本批接口/页面同批落地，避免先种菜单留下能配但不生效的假功能。
        versionTracker.applyOnce("iam:merchant-data-auth-menu-v1", this::seedMerchantDataAuthMenu,
                this::verifyMerchantDataAuthMenu);
        // 批次6 第二步 S3a：「員工賬號管理」从集团列表行操作拆成商家中台下的独立菜单。
        // 拆分理由：行操作只能按集团逐个进入，而运营真实的用法是「全量检索某个员工账号」。
        versionTracker.applyOnce("biz:merchant-employee-menu-v1", this::seedMerchantEmployeeMenu,
                this::verifyMerchantEmployeeMenu);
        // 商家中台菜单重构（用户确认的三分组）：集团 / 门店 / 员工。
        // 「外賣到家」「團購到店」两个按业务看门店的菜单一并下线：門店列表自带业务类型筛选，功能重复。
        versionTracker.applyOnce("merchant:menu-restructure-v1", this::restructureMerchantMenus,
                this::verifyMerchantMenuRestructure);
        // 外賣到家 / 團購到店 / 超市百貨 三个系统的菜单恢复层级（2026-12-14 用户要求）：
        // 2026-12-13 扁平化把全部叶子升为顶级，现在按源系统三段（門店管理 / 商品管理 / 訂單中心）分组。
        versionTracker.applyOnce("biz:vertical-menu-hierarchy-v1", this::groupVerticalSystemMenus,
                this::verifyVerticalMenuHierarchy);
        // 規則中心新增「時段配置」獨立版塊：餐段時段是全系統公共口徑（廣告購買、訂單推廣狀態、
        // 後續商家主營時段都讀它），不掛在「廣告投放規則」下（422 前的旧名「廣告銷售規則」）。存量庫 V_MENU_SEED 已記賬不會重跑，
        // 故掛獨立版本鍵一次性落菜單，並把存量規則授權複製過來避免上線瞬間只有 admin 能進。
        versionTracker.applyOnce("core:rule-meal-slot-menu-v1", this::seedRuleMealSlotMenu,
                this::verifyRuleMealSlotMenu);
        // 机翻引擎配置表 + 种子数据（每次启动幂等检查, 不受 V_SCHEMA 版本门控）
        migrateMtEngineTable();
        // 迁移旧表数据到统一 OA 表
        versionTracker.applyOnce("core:oa-data-migrate-v1", this::migrateOaData);
        // 修复已迁移数据的空字段（从 biz_fin_approval 重新同步）
        versionTracker.applyOnce("core:oa-data-migrate-v3", this::fixMigratedOaData);
        // 修复 AI 申请记录的节点名称和审批人（从 biz_workflow_config 读取）
        versionTracker.applyOnce("core:oa-data-migrate-v5", this::fixAiAccessOaData);
        versionTracker.applyOnce(V_MENU_SEED, () -> {
            seedSystemMenus();
            adjustAiCenterMenus();
        });
        // 專屬贈送（品牌商家 KA / 聯盟商家）菜單：與頁面同批落地，存量庫掛獨立版本鍵一次性落庫
        versionTracker.applyOnce("adpromo:gift-exclusive-menu-v1.0",
                this::seedGiftExclusiveMenu, this::verifyGiftExclusiveMenu);
        // 商家中台 · 商戶集團管理域：存量库 V_MENU_SEED 已记账、种子不会重跑，按 325/326 同款机制用独立版本键
        // 一次性收敛「父级目录 + 8 个子菜单」结构（补 4 个新菜单，既有 4 个改父级/改名/改序/改图标）；
        // 新库由 seedSystemMenus 的 menus.put 直接写入，两条路径收敛到同一状态。
        versionTracker.applyOnce("merchant:group-menus-v2", this::restructureMerchantGroupMenus);
        // 集團權限(運營主管) 从商家中台迁到权限管理系统（iam）：门店账号后续主要操作商家经营系统菜单，
        // 集团侧角色授权属平台治理面。存量库由一次性迁移改父级/归属/图标/排序。
        versionTracker.applyOnce("iam:merchant-role-menu-v1", this::moveMerchantRoleMenuToIam);
        // 商家中台批次2：外賣到家独立系统（批次3/4 菜单就绪后再扩展本方法）。
        // 存量库 V_MENU_SEED 已记账不会重跑，故挂独立版本键一次性落菜单。
        versionTracker.applyOnce("biz:business-vertical-menus-v1", this::seedBusinessVerticalMenus);
        // 團購到店系统菜单随批次3 分三段推进，每段菜单与页面同批交付（菜单先于页面会造出空入口）。
        versionTracker.applyOnce("biz:groupbuy-store-menus-v1", this::seedGroupbuyStoreMenus);
        versionTracker.applyOnce("biz:groupbuy-product-menus-v1", this::seedGroupbuyProductMenus);
        // 團購到店·订单中心（批次3 第三段）：四个只读台账 + 一份高频词配置
        versionTracker.applyOnce("biz:groupbuy-order-menus-v1", this::seedGroupbuyOrderMenus);
        // 超市百貨（批次4）：不建第二套商品/订单表，复用 biz_delivery_* 的 channel=2，菜单与权限锚点独立
        versionTracker.applyOnce("biz:supermarket-menus-v1", this::seedSupermarketMenus);
        // 存量库收敛：把已种出的「外賣到家/團購到店」一级目录去掉，子菜单升为系统顶级。
        // 必须在三段菜单种子之后执行，否则被提升的子菜单又会被下一次重跑挂回根目录。
        versionTracker.applyOnce("biz:vertical-menu-flatten-v1", this::flattenVerticalMenus,
                this::verifyVerticalMenuFlatten);
        // 321: 「商家評分透視」→「商家權重分排名」。占比（權重）配置模塊已停用，
        // 頁面只展示三維度得分合計；種子不會覆蓋存量名稱，故用一次性遷移改名。
        versionTracker.applyOnce("ads:merchant-score-menu-rename-v1", this::renameMerchantScoreInsightMenu);
        // 325: 「商家權重分排名」调整到「實驗沙盤」分组第一位。种子不覆盖存量 sort_order，存量库需一次性重排；新库由种子直接按新顺序写入。
        versionTracker.applyOnce("ads:merchant-score-menu-first-v1", this::moveMerchantScoreInsightMenuFirst);
        // 326: 「商家權重分排名」→「商家權重分」。菜单名只留实体名、不带页面后缀；同样因种子只增不改存量名称，用一次性迁移收敛。
        versionTracker.applyOnce("ads:merchant-score-menu-rename-v2", this::renameMerchantScoreInsightMenuV2);
        // 345: 「詞庫管理」→「算法推薦詞庫」的历史迁移。本菜单是算法推荐用的词库，与搜索运营系统的「搜索詞庫」不是一回事；
        //      当前定版名由 349 继续收敛为「推薦算法詞庫」，种子只新增不覆盖存量名称与已填的 name_en。
        versionTracker.applyOnce("ads:promotion-word-library-menu-rename-v1",
                this::renamePromotionWordLibraryMenu, this::verifyPromotionWordLibraryMenuRename);
        // 349: 「算法推薦詞庫」→「推薦算法詞庫」。产品统一为「推荐算法 + 词库」的词序；
        //      345 已记账的环境不会重跑，故用新版本键收敛存量菜单与菜单翻译。
        versionTracker.applyOnce("ads:promotion-word-library-menu-rename-v2",
                this::renamePromotionWordLibraryMenuV2, this::verifyPromotionWordLibraryMenuRenameV2);
        // 354: 「團購管理」→「到店業務(團購)」，「秒殺商品登記」→「商品管理」。
        //      种子只新增不覆盖存量名称，必须用独立版本键收敛菜单与菜单翻译。
        versionTracker.applyOnce("ads:group-purchase-product-menu-rename-v1",
                this::renameGroupPurchaseProductMenus, this::verifyGroupPurchaseProductMenuRename);
        // P3 菜单合并：下线「广告推荐 → 到店业务 → 商品管理」(flash-sale-register)，
        //      保留入口收敛到「商家中台 → 团购到店 → 商品列表」(groupbuy-product-list)。
        versionTracker.applyOnce("ads:retire-flash-sale-register-menu-v1",
                this::retireFlashSaleRegisterMenu, this::verifyFlashSaleRegisterRetired);
        // 店鋪隨心推 IA 调整：平台端「廣告銷售」更名為「廣告代投」，只改展示名与菜单译文，
        // menu_key、路由、权限与 API 保持不变。
        versionTracker.applyOnce("ads:ad-sales-menu-rename-v1",
                this::renameAdSalesMenu, this::verifyAdSalesMenuRename);
        // 420: 「廣告代投」再更名為「廣告投放」，同样只改展示名与菜单译文，
        // menu_key、路由、权限与 API 保持不变；运营自定义名称不覆盖。
        versionTracker.applyOnce("ads:ad-sales-menu-rename-v2",
                this::renameAdSalesMenuV2, this::verifyAdSalesMenuRenameV2);
        // 421: 定版名落地后，库侧仍是旧名的两处词条同步（广告页标题的机翻旧译 + 门户系统说明）。
        versionTracker.applyOnce("ads:ad-sales-placement-wording-v1",
                this::alignAdSalesPlacementTranslations, this::verifyAdSalesPlacementTranslations);
        // 422: 規則中心「廣告銷售規則」随广告菜单同步更名為「廣告投放規則」，同样只改展示名与菜单译文，
        // menu_key、/rule-center/ad-sales 路由、权限与规则 key 一律不变。
        versionTracker.applyOnce("core:rule-ad-sales-menu-rename-v1",
                this::renameRuleAdSalesMenu, this::verifyRuleAdSalesMenuRename);
        // 356: helper 缺陷补偿——renameMenuAndSyncTranslations 曾按裸 menuKey 查 sys_translation
        //      （少了 menu. 前缀），迁移改过名的菜单翻译行 zh-TW/en 从未同步；本迁移把受影响菜单对齐 sys_menu 真源。
        versionTracker.applyOnce("core:menu-rename-translation-repair-v1",
                this::repairMenuRenameTranslations, this::verifyMenuRenameTranslations);
        // 357: 全量对齐——EAM/AI/RDM 等域历史改名均未同步 sys_translation.menu.*（约 70 个菜单 zh-TW 漂移），
        //      本迁移把所有菜单译文行的 zh-TW/en 对齐 sys_menu 真源，其余语言旧值删除交给回填与机翻。
        versionTracker.applyOnce("core:menu-translation-full-align-v1",
                this::alignAllMenuTranslations, this::verifyAllMenuTranslationsAligned);
        // 旧版 JSON 权限迁移必须晚于菜单种子化执行:
        // 否则 resolveMenuId 会为尚未种子的菜单键创建占位菜单(name=menu_key, parent_id=NULL),
        // 被菜单树 buildTree 的孤儿兜底逻辑顶成一级菜单(生产事故: 实验沙盘子菜单顶到一级)
        versionTracker.applyOnce("core:legacy-perm-migrate-v1", () -> {
            migrateRolePermissions();
            migrateDepartmentPermissions();
        });
        versionTracker.applyOnce("core:fin-batch-uk-v1", this::fixFinBatchUniqueKey);
        versionTracker.applyOnce("core:builtin-accounts-v1", this::migrateBuiltinAccounts);
        // 收敛超级管理员: 内置超管唯一(MF00001)，清理非内置账号误绑的 admin 角色引用。
        // 历史上仅 198_dedup_super_admin.sql 手动在开发库执行(affected=19)，未进迁移框架，
        // 导致生产角色管理仍见大量绑定成员且被判定超管直通(权限旁路)。登记后各环境启动自动收敛。
        versionTracker.applyOnce("core:super-admin-dedup-v1", this::dedupSuperAdminBindings, this::verifySuperAdminDedup);
        // 恢复独立的内置系统管理员账号 admin, 并把存量超管(历史上是员工工号 MF00001)降级为普通账号。
        // 顺序不变量: 必须晚于 core:super-admin-dedup-v1(复用其收敛逻辑剥离降级账号的 admin 角色绑定),
        // 且必须早于 migrateEmpIdToMF()——后者每次启动把所有非 MF 格式登录账号重编号,
        // 未排除系统账号会让 admin 在下次重启被改名成 MFxxxxx、系统失去超管入口。
        versionTracker.applyOnce("core:builtin-admin-account-v1",
                this::migrateBuiltinAdminAccount, this::verifyBuiltinAdminAccount);
        // 为所有缺少职务记录的员工补一条默认「入职」记录
        versionTracker.applyOnce("core:emp-position-backfill-v1", this::backfillInitialPositionRecords);
        // v24b: 恢复被 v23 清理逻辑误删的 asset-claim / asset-return 菜单
        versionTracker.applyOnce("core:eam-restore-v1", this::restoreEamClaimReturnMenus);
        // v24c: 移除「统计报表」菜单（已与「资产看板」合并）
        versionTracker.applyOnce("core:eam-remove-report-v1", this::removeAssetReportMenu);
        // v25: 「资产流转」改名为「资产管理」
versionTracker.applyOnce("core:eam-rename-flow-ops-v1", this::renameAssetFlowOpsMenu);
// v26: 「领用管理」改名为「领用归还」
versionTracker.applyOnce("core:eam-rename-claim-v1", this::renameAssetClaimMenu);
        // v27: 删除 ai_access_request 表（AI 申请已统一写入 biz_oa_request）
        versionTracker.applyOnce("core:drop-ai-access-request-v1", this::dropAiAccessRequestTable);
        // v29: 「领用归还」改名为「领用管理」
        versionTracker.applyOnce("core:eam-rename-claim-v2", this::renameAssetClaimToManage);
        // v39: 资产流转五个三级菜单统一改名（領用資產/借用資產/資產歸還/資產調撥/資產交接）
        versionTracker.applyOnce("core:eam-rename-asset-flow-menus-v1", this::renameAssetFlowSubMenus);
        // v40: 基础配置子菜单重命名（分類庫/品牌產品庫/倉庫管理）
        versionTracker.applyOnce("core:eam-rename-basic-config-menus-v1", this::renameBasicConfigMenus);
        // v30: 钉钉通知种子数据（sys_config + mcp_tool）
        versionTracker.applyOnce("core:dingtalk-notification-v1", this::seedDingTalkNotification);
        // v31: 补充 ai_access 流程类型到 biz_oa_process 和 biz_workflow_config
        versionTracker.applyOnce("core:oa-ai-access-seed-v1", this::seedAiAccessProcessType);
        // v44: 集团人事二级菜单分组化（員工檔案/入轉調離/基礎配置）
        versionTracker.applyOnce("core:hr-menu-groups-v44", this::migrateHrMenuGroupsV44);
        // v33: 通知渠道多场景配置改造（新建 sys_notification_channel 表 + 迁移旧 sys_config 数据）
        versionTracker.applyOnce("core:notification-channel-refactor-v1", this::migrateNotificationChannel);
        // 以下为低成本兜底逻辑(无待迁移数据时仅 1~2 条查询), 每次启动保留执行
        migrateEmpIdToMF();
        // 内置系统管理员账号自愈: 一次性迁移 core:builtin-admin-account-v1 的 verify 记版本后不再运行,
        // 若 admin 在运行期被改名/工号化(历史事故: 唯一超管 username 变成 MFxxxxx, admin 登录提示账号不存在),
        // 每次启动兜底恢复。必须紧随 migrateEmpIdToMF 之后、resetPasswordIfNeeded(按 username='admin' 查)之前
        reconcileBuiltinAdminAccount();
        migrateDeptCodeToBM();
        resetPasswordIfNeeded(BuiltinAccounts.ADMIN_USERNAME, resolveBootstrapPassword());
        ensureDeptAdSalesPermission();
        fixAssetMenuGrouping();
        // v40: 菜单真值自愈（每次启动幂等）——名称正名/繁体化、空目录清理、sort 唯一化、
        //      icon 与 name_en 回填。必须晚于种子化与各分组初始化器, 否则会被其默认值覆盖
        reconcileMenuMasterData();
        // v45: 退役一级包装目录。必须晚于种子化与 reconcileMenuMasterData（后者靠父级继承
        //      回填 system_code，壳在时才能给子菜单传归属），否则子菜单会丢系统归属。
        retireSystemWrapperDirectories();
        // 英文名称仅补空, 开销为若干条 UPDATE, 每次启动执行以保证新增菜单不缺英文名
        seedMenuEnglishNames();
        // v32: 广告格子占用计数器建表+自愈式回填 (防并发超卖, 与订单明细同事务维护)
        ensureAdCellQuota();
        // 同步产品版本号到 sys_config (每次启动保持与代码一致)
        syncProductVersion();
    }

    /**
     * 广告格子占用计数器 (biz_ad_cell_quota): 幂等建表 + 自愈式回填
     * <p>
     * 「无敌星星/盘活复苏」下单时以此表原子占位防并发超卖；回填口径与库存展示一致
     * (delivery_status IN (1,2) 的活跃明细按格子聚合), 已有计数行每次启动覆盖为聚合值,
     * 计数器与明细漂移时自动校正。明细表尚未创建时(全新库)跳过并告警, 下次启动重试。
     */
    private void ensureAdCellQuota() {
        try {
            jdbcTemplate.execute("CREATE TABLE IF NOT EXISTS biz_ad_cell_quota ("
                    + "id BIGINT NOT NULL AUTO_INCREMENT COMMENT '主键ID', "
                    + "module VARCHAR(20) NOT NULL COMMENT '广告模块: star(无敌星星)/revive(盘活复苏)', "
                    + "biz_date DATE NOT NULL COMMENT '投放日期', "
                    + "region INT NOT NULL DEFAULT 0 COMMENT '商圈', "
                    + "meal_slot VARCHAR(20) NOT NULL DEFAULT '' COMMENT '餐段时段, 无餐段维度的模块存空串', "
                    + "taken INT NOT NULL DEFAULT 0 COMMENT '已占用个数(活跃明细数)', "
                    + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                    + "PRIMARY KEY (id), "
                    + "UNIQUE KEY uk_module_cell (module, biz_date, region, meal_slot)"
                    + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='广告格子占用计数器(防并发超卖)'");
            // 无敌星星: 商圈x日期x餐段
            jdbcTemplate.update("INSERT INTO biz_ad_cell_quota (module, biz_date, region, meal_slot, taken) "
                    + "SELECT 'star', i.biz_date, i.region, i.meal_slot, COUNT(*) "
                    + "FROM biz_ad_order_item_star i WHERE i.delivery_status IN (1, 2) "
                    + "GROUP BY i.biz_date, i.region, i.meal_slot "
                    + "ON DUPLICATE KEY UPDATE taken = VALUES(taken)");
            // 盘活复苏: 商圈x日期（无餐段维度）
            jdbcTemplate.update("INSERT INTO biz_ad_cell_quota (module, biz_date, region, meal_slot, taken) "
                    + "SELECT 'revive', i.biz_date, i.region, '', COUNT(*) "
                    + "FROM biz_ad_order_item_revive i WHERE i.delivery_status IN (1, 2) "
                    + "GROUP BY i.biz_date, i.region "
                    + "ON DUPLICATE KEY UPDATE taken = VALUES(taken)");
        } catch (Exception e) {
            log.warn("广告格子占用计数器初始化失败(明细表未就绪? 下次启动重试): {}", e.getMessage());
        }
    }

    /** 幂等建系统配置表；历史库已存在时跳过。 */
    private void ensureSysConfigTable() {
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS sys_config ("
            + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
            + "config_key VARCHAR(100) NOT NULL UNIQUE COMMENT '配置项唯一标识（如 session_idle_timeout_ms）', "
            + "config_value VARCHAR(500) NOT NULL COMMENT '配置值', "
            + "description VARCHAR(200) DEFAULT NULL COMMENT '配置说明', "
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"
            + ") COMMENT '系统配置表（通用 key-value 存储）'");
    }

    /** 将代码中声明的产品版本号同步写入 sys_config (幂等: INSERT ... ON DUPLICATE KEY UPDATE) */
    private void syncProductVersion() {
        try {
            jdbcTemplate.update(
                    "INSERT INTO sys_config (config_key, config_value, description) VALUES (?, ?, ?) "
                            + "ON DUPLICATE KEY UPDATE config_value = VALUES(config_value)",
                    "product_version", PRODUCT_VERSION,
                    "产品版本号 (Semantic Versioning), 与 pom.xml / package.json 同步");
        } catch (Exception e) {
            log.warn("产品版本号同步失败: {}", e.getMessage());
        }
    }

    /** 内置账号迁移: 登录账号统一为工号, 移除 guest 账号 (旧库 admin 账号由 migrateEmpIdToMF 统一重编号) */
    private void migrateBuiltinAccounts() {
        int removed = jdbcTemplate.update("DELETE FROM sys_user WHERE username = 'guest'");
        if (removed > 0) {
            log.info("已移除内置 guest 账号");
        }
    }

    /**
     * 从非内置超管账号的 function_roles 中移除内置 admin 角色绑定（一个系统仅允许
     * sys_user.role='admin' 的内置超管）。逐行 JSON 解析重写，不用 MySQL 专有 JSON 函数，
     * H2(MODE=MySQL) 单测可跑。清掉绑定后必须 evictAll：同步清缓存并递增全局 revision，
     * 多副本实例下次读自动重载。失败不吞异常（applyOnce 不记版本，下次启动重试）。
     */
    private void dedupSuperAdminBindings() {
        List<Long> adminRoleIds = jdbcTemplate.queryForList(
                "SELECT id FROM sys_role WHERE code = 'admin' AND deleted = 0", Long.class);
        if (adminRoleIds.isEmpty()) {
            log.warn("未找到内置 admin 角色，跳过超级管理员收敛");
            return;
        }
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, function_roles FROM sys_user WHERE deleted = 0 AND role <> 'admin' AND function_roles IS NOT NULL");
        int cleaned = 0;
        for (Map<String, Object> row : rows) {
            List<Long> bound = JsonUtils.parseLongList((String) row.get("function_roles"));
            if (bound.isEmpty() || bound.stream().noneMatch(adminRoleIds::contains)) {
                continue;
            }
            List<Long> kept = bound.stream().filter(id -> !adminRoleIds.contains(id)).toList();
            jdbcTemplate.update(
                    "UPDATE sys_user SET function_roles = ?, updated_by = 'system-super-admin-dedup' WHERE id = ?",
                    kept.isEmpty() ? null : JsonUtils.toJson(kept), row.get("id"));
            cleaned++;
        }
        if (cleaned > 0) {
            permissionService.evictAll();
            log.info("超级管理员收敛完成: 清理误绑 admin 角色账号 {} 个，权限缓存已全局失效", cleaned);
        }
    }

    /** 后置校验：非内置超管账号不得再绑定 admin 角色，未收敛则不记版本、下次启动重试。 */
    private void verifySuperAdminDedup() {
        List<Long> adminRoleIds = jdbcTemplate.queryForList(
                "SELECT id FROM sys_role WHERE code = 'admin' AND deleted = 0", Long.class);
        if (adminRoleIds.isEmpty()) {
            return;
        }
        // 逐行扫描代替 JSON 函数：候选仅为非内置超管且绑了角色的账号，与 dedup 同口径判交集
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, function_roles FROM sys_user WHERE deleted = 0 AND role <> 'admin' AND function_roles IS NOT NULL");
        for (Map<String, Object> row : rows) {
            List<Long> bound = JsonUtils.parseLongList((String) row.get("function_roles"));
            if (bound.stream().anyMatch(adminRoleIds::contains)) {
                throw new IllegalStateException("账号 id=" + row.get("id") + " 仍绑定内置 admin 角色，收敛未完成");
            }
        }
    }

    /**
     * 恢复独立的内置系统管理员账号 {@code admin}，并把存量超管（历史上是员工工号 MF00001）降级为普通账号。
     * <p>
     * 背景见 {@link BuiltinAccounts}。三步顺序经过刻意安排，任何一步失败都不会让系统失去超管：
     * <ol>
     *   <li>先建好/修复 {@code admin} 账号（密码继承存量超管的 BCrypt 哈希，不新增硬编码密钥）；</li>
     *   <li>再把其余 {@code role='admin'} 的账号降级为 {@code guest}；</li>
     *   <li>最后复用 {@link #dedupSuperAdminBindings()} 剥离降级账号 function_roles 里可能绑定的 admin 角色
     *       ——否则它仍会走「绑定超管角色」这条直通路径（{@code PermissionServiceImpl.load}），降级形同虚设。</li>
     * </ol>
     * 降级改变了权限判定结果，必须 {@code evictAll()}（含全局 revision 递增，多副本实例下次读自动重载）。
     * 失败不吞异常：applyOnce 不记版本，下次启动重试。
     */
    private void migrateBuiltinAdminAccount() {
        boolean bootstrapped = ensureBuiltinAdminAccount();
        int demoted = demoteLegacySuperAdmins();
        dedupSuperAdminBindings();
        if (demoted > 0 || bootstrapped) {
            permissionService.evictAll();
        }
        log.info("内置系统管理员账号 [{}] 已就绪(引导密码={}), 存量超管降级 {} 个, 权限缓存已全局失效",
                BuiltinAccounts.ADMIN_USERNAME, bootstrapped, demoted);
    }

    /**
     * 确保 {@code admin} 系统账号存在且符合系统账号口径（无工号/无部门职位/超管/启用）。
     * <p>
     * 密码来源按优先级：
     * <ol>
     *   <li>账号已存在且密码是合法 BCrypt → 原样保留，不强制改密（避免重复迁移把人已改的密码又打上强制标记）；</li>
     *   <li>继承存量超管（{@code role='admin'} 且非 admin）的密码哈希 → 当前管理员用原密码即可接管，
     *       同时置 {@code must_change_password=1} 强制首登改密，把「两个账号共用一个密码」的窗口立即关掉；</li>
     *   <li>全新库只有 {@code 01_init_system.sql} 的占位哈希（无可继承对象）→ 用引导密码兜底，同样强制首登改密。</li>
     * </ol>
     * 刻意不打印任何密码值或哈希（安全规范：日志脱敏）。
     *
     * @return true=本次写入了引导密码（占位符/无可继承哈希），false=密码来自继承或原有合法值
     */
    private boolean ensureBuiltinAdminAccount() {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, password FROM sys_user WHERE username = ?", BuiltinAccounts.ADMIN_USERNAME);
        if (!rows.isEmpty()) {
            Map<String, Object> row = rows.get(0);
            long id = ((Number) row.get("id")).longValue();
            String password = (String) row.get("password");
            // 复活软删残留并归一为系统账号口径；工号/部门/职位一律清空，防止被当成员工统计
            jdbcTemplate.update("UPDATE sys_user SET role = 'admin', status = 1, deleted = 0, emp_id = NULL, "
                            + "name = ?, department = NULL, department_id = NULL, position = NULL, position_id = NULL, "
                            + "updated_by = ? WHERE id = ?",
                    BuiltinAccounts.ADMIN_DISPLAY_NAME, BUILTIN_ADMIN_OPERATOR, id);
            if (isValidBcrypt(password)) {
                return false;
            }
            bootstrapPassword(id, true);
            return true;
        }
        String inherited = lookupInheritablePasswordHash();
        if (inherited != null) {
            jdbcTemplate.update("INSERT INTO sys_user (username, password, name, emp_id, avatar, role, "
                            + "department, position, status, deleted, must_change_password, updated_by) "
                            + "VALUES (?, ?, ?, NULL, 'pikachu-default', 'admin', NULL, NULL, 1, 0, 1, ?)",
                    BuiltinAccounts.ADMIN_USERNAME, inherited, BuiltinAccounts.ADMIN_DISPLAY_NAME,
                    BUILTIN_ADMIN_OPERATOR);
            return false;
        }
        Long id = insertBuiltinAdminShell();
        bootstrapPassword(id, true);
        return true;
    }

    /** 无可继承哈希时先落一行（password 列 NOT NULL，先占位再由 {@link #bootstrapPassword} 覆盖） */
    private Long insertBuiltinAdminShell() {
        jdbcTemplate.update("INSERT INTO sys_user (username, password, name, emp_id, avatar, role, "
                        + "department, position, status, deleted, must_change_password, updated_by) "
                        + "VALUES (?, ?, ?, NULL, 'pikachu-default', 'admin', NULL, NULL, 1, 0, 1, ?)",
                BuiltinAccounts.ADMIN_USERNAME, "", BuiltinAccounts.ADMIN_DISPLAY_NAME, BUILTIN_ADMIN_OPERATOR);
        Long id = jdbcTemplate.queryForObject("SELECT id FROM sys_user WHERE username = ?",
                Long.class, BuiltinAccounts.ADMIN_USERNAME);
        if (id == null) {
            throw new IllegalStateException("内置系统管理员账号写入后回读缺失: " + BuiltinAccounts.ADMIN_USERNAME);
        }
        return id;
    }

    /** 写入引导密码（BCrypt）并置强制首登改密标记。失败抛出，不吞异常。 */
    private void bootstrapPassword(long userId, boolean mustChangePassword) {
        int updated = jdbcTemplate.update(
                "UPDATE sys_user SET password = ?, must_change_password = ?, updated_by = ? WHERE id = ?",
                passwordEncoder.encode(resolveBootstrapPassword()), mustChangePassword ? 1 : 0,
                BUILTIN_ADMIN_OPERATOR, userId);
        if (updated != 1) {
            throw new IllegalStateException("内置系统管理员账号引导密码写入失败: id=" + userId);
        }
    }

    /**
     * 解析内置管理员引导口令, 优先级: {@code ADMIN_BOOTSTRAP_PASSWORD} 环境变量 &gt;
     * 已存在的落盘文件 &gt; 新生成的随机口令(写入文件, 权限 600)。
     * <p>
     * 同一进程内只解析一次并缓存: {@link #resetPasswordIfNeeded} 与 {@link #bootstrapPassword}
     * 都会在启动期触发, 若每次重新随机, 后一次写入会把前一次的口令覆盖成无人可知的新值。
     * <p>
     * 刻意不把口令写进日志: 日志会进采集、备份与第三方管道, 等于把凭据扩散到更多地方。
     * 若连落盘也失败, 只报错不打印口令 —— 宁可管理员账号暂时不可用(设置环境变量后重启即可恢复),
     * 也不把凭据落到公开面上。安全优先于便利。
     */
    private String resolveBootstrapPassword() {
        String cached = resolvedBootstrapPassword;
        if (cached != null) {
            return cached;
        }
        synchronized (this) {
            if (resolvedBootstrapPassword == null) {
                resolvedBootstrapPassword = loadOrGenerateBootstrapPassword();
            }
            return resolvedBootstrapPassword;
        }
    }

    /** 按环境变量 &gt; 已落盘文件 &gt; 新生成随机口令 的顺序解析; 全部路径均不打印口令值 */
    private String loadOrGenerateBootstrapPassword() {
        if (StringUtils.hasText(configuredBootstrapPassword)) {
            log.info("内置管理员引导口令来自 ADMIN_BOOTSTRAP_PASSWORD 环境变量(值不记录日志)");
            return configuredBootstrapPassword.trim();
        }
        Path file = Path.of(bootstrapPasswordFilePath);
        String existing = readBootstrapPasswordFile(file);
        if (existing != null) {
            log.warn("复用 {} 中已生成的引导口令; 该文件仍含可用凭据, 首登改密后请立即删除", file.toAbsolutePath());
            return existing;
        }
        String generated = randomBootstrapPassword();
        if (writeBootstrapPasswordFile(file, generated)) {
            log.warn("已为内置管理员生成随机引导口令并写入 {}(权限 600)。"
                            + "请读取该文件完成首次登录、立即改密并删除文件; 或改用 ADMIN_BOOTSTRAP_PASSWORD 环境变量",
                    file.toAbsolutePath());
        } else {
            log.error("无法写入引导口令文件 {}, 且不打印口令值: 本次启动写入的内置管理员口令无人可知, "
                    + "该账号将暂时无法登录。请设置 ADMIN_BOOTSTRAP_PASSWORD 环境变量后重启后端。", file.toAbsolutePath());
        }
        return generated;
    }

    /** 生成强随机引导口令(每位由 SecureRandom 从 62 个字符中等概率抽取) */
    private String randomBootstrapPassword() {
        SecureRandom random = new SecureRandom();
        StringBuilder sb = new StringBuilder(BOOTSTRAP_PASSWORD_LENGTH);
        for (int i = 0; i < BOOTSTRAP_PASSWORD_LENGTH; i++) {
            sb.append(BOOTSTRAP_ALPHABET.charAt(random.nextInt(BOOTSTRAP_ALPHABET.length())));
        }
        return sb.toString();
    }

    /** 读取已落盘的引导口令; 文件不存在、格式不符或值为空均返回 null */
    private String readBootstrapPasswordFile(Path file) {
        if (!Files.isRegularFile(file)) {
            return null;
        }
        try {
            for (String line : Files.readAllLines(file)) {
                String trimmed = line.trim();
                if (trimmed.startsWith(BOOTSTRAP_PASSWORD_FILE_KEY)) {
                    String value = trimmed.substring(BOOTSTRAP_PASSWORD_FILE_KEY.length()).trim();
                    if (!value.isEmpty()) {
                        return value;
                    }
                }
            }
        } catch (IOException e) {
            log.warn("读取引导口令文件失败: {}", e.getMessage());
        }
        return null;
    }

    /** 以 600 权限落盘引导口令; 失败返回 false(调用方不会转为打印口令) */
    private boolean writeBootstrapPasswordFile(Path file, String password) {
        try {
            Path parent = file.getParent();
            if (parent != null) {
                Files.createDirectories(parent);
            }
            Files.writeString(file, "# 由后端启动期生成, 仅供内置管理员首次登录; 改密后请立即删除本文件\n"
                    + BOOTSTRAP_PASSWORD_FILE_KEY + password + "\n");
            try {
                Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rw-------"));
            } catch (UnsupportedOperationException e) {
                log.warn("当前文件系统不支持 POSIX 权限, 未收紧 {} 权限; 请尽快改密并删除该文件", file);
            }
            return true;
        } catch (IOException e) {
            log.warn("写入引导口令文件 {} 失败: {}", file, e.getMessage());
            return false;
        }
    }

    /**
     * 取存量超管的密码哈希作为新系统账号的初始密码：不新增硬编码密钥，
     * 且当前持有超管权限的人无需换密码即可接管 {@code admin}。
     * 多个候选时按 id 升序取第一个合法哈希（口径确定、可重放）；无合法哈希返回 null。
     */
    private String lookupInheritablePasswordHash() {
        List<String> hashes = jdbcTemplate.queryForList(
                "SELECT password FROM sys_user WHERE LOWER(role) = 'admin' AND deleted = 0 AND username <> ? ORDER BY id",
                String.class, BuiltinAccounts.ADMIN_USERNAME);
        return hashes.stream().filter(this::isValidBcrypt).findFirst().orElse(null);
    }

    /**
     * 把除内置系统账号以外的所有超管降级为普通账号。
     * <p>只改 {@code sys_user.role}，不动 function_roles（角色绑定由随后的 dedup 统一收敛），
     * 也不动姓名/部门/工号——它仍是可用员工账号，后续权限由 HR 在界面上按角色/部门正常授予。
     */
    private int demoteLegacySuperAdmins() {
        return jdbcTemplate.update("UPDATE sys_user SET role = 'guest', updated_by = ? "
                        + "WHERE LOWER(role) = 'admin' AND deleted = 0 AND username <> ?",
                BUILTIN_ADMIN_OPERATOR, BuiltinAccounts.ADMIN_USERNAME);
    }

    /**
     * 后置校验：存活超管必须唯一且就是内置系统账号 {@code admin}、处于启用状态、密码可登录。
     * <p>校验不过 → applyOnce 不记版本、写失败审计、下次启动重试，杜绝「超管被降级但 admin 没建起来」的锁死态。
     */
    private void verifyBuiltinAdminAccount() {
        List<Map<String, Object>> alive = jdbcTemplate.queryForList(
                "SELECT username, password, status FROM sys_user WHERE LOWER(role) = 'admin' AND deleted = 0");
        if (alive.size() != 1) {
            throw new IllegalStateException("内置超管收敛未完成: 存活超管账号应为 1 个, 实际 " + alive.size());
        }
        Map<String, Object> admin = alive.get(0);
        String username = admin.get("username") == null ? "" : String.valueOf(admin.get("username"));
        if (!BuiltinAccounts.ADMIN_USERNAME.equalsIgnoreCase(username)) {
            throw new IllegalStateException("存活超管账号不是内置系统账号 " + BuiltinAccounts.ADMIN_USERNAME
                    + ", 实际为: " + username);
        }
        Object status = admin.get("status");
        if (status == null || ((Number) status).intValue() != 1) {
            throw new IllegalStateException("内置系统管理员账号处于停用状态, 无法登录接管");
        }
        if (!isValidBcrypt((String) admin.get("password"))) {
            throw new IllegalStateException("内置系统管理员账号密码不是合法 BCrypt 值, 无法登录接管");
        }
        // 降级账号不得再经角色绑定拿到超管直通
        verifySuperAdminDedup();
    }

    /** 是否合法 BCrypt 哈希（$2a/$2b/$2y 前缀且长度达标）；用于区分「真实密码」与 SQL 脚本里的占位符 */
    private boolean isValidBcrypt(String hash) {
        return hash != null && hash.startsWith("$2") && hash.length() >= 60;
    }

    /**
     * 存量工号迁移: 将所有非 MF 格式登录账号的员工(含逻辑删除记录)按 id 升序重编号为 MF00001+,
     * 登录账号与工号同步更新; 已是 MF 格式的记录不变, 重复启动幂等
     * <p>
     * <b>必须排除内置系统账号与超管</b>: 本方法每次启动执行, 而 {@code admin} 天然不匹配 {@code ^MF[0-9]+$},
     * 不排除会在下次重启把系统管理员改名成 MFxxxxx —— 超管入口随之消失, 且工号序列被占位。
     * 这正是历史上 {@code admin} 变成 {@code MF00001} 的原因。
     * <p>
     * 除 {@code username='admin'} 外, 还额外排除 {@code role='admin'} 的超管(双保险): 一旦内置 admin 的
     * username 因任何原因丢失(被改成非 admin 值), 仅靠 username 排除会失效, 超管仍会被工号化;
     * 而超管本就不是员工, 任何情况下都不应进入工号重编号。与 {@link #reconcileBuiltinAdminAccount()} 形成兜底闭环。
     */
    private void migrateEmpIdToMF() {
        List<Long> ids = jdbcTemplate.queryForList(
                "SELECT id FROM sys_user WHERE username NOT REGEXP '^MF[0-9]+$' AND username <> ? "
                        + "AND LOWER(role) <> 'admin' ORDER BY id",
                Long.class, BuiltinAccounts.ADMIN_USERNAME);
        if (ids.isEmpty()) {
            return;
        }
        Integer maxSeq = jdbcTemplate.queryForObject(
                "SELECT IFNULL(MAX(CAST(SUBSTRING(username, 3) AS UNSIGNED)), 0) FROM sys_user "
                        + "WHERE username REGEXP '^MF[0-9]+$'",
                Integer.class);
        int seq = maxSeq == null ? 0 : maxSeq;
        for (Long id : ids) {
            String empId = String.format("MF%05d", ++seq);
            jdbcTemplate.update("UPDATE sys_user SET username = ?, emp_id = ? WHERE id = ?", empId, empId, id);
        }
        log.info("已将 {} 个存量员工工号迁移为 MF 自增格式", ids.size());
    }

    /**
     * 内置系统管理员账号自愈(每次启动执行, 不受 {@code core:builtin-admin-account-v1} 的 applyOnce 门控)。
     * <p>
     * 该迁移是一次性的: 首次执行并记版本后, 其 {@link #verifyBuiltinAdminAccount()} 不再运行。
     * 一旦 {@code admin} 账号在运行期被改名/工号化(历史事故: 唯一存活超管的 username 变成 {@code MFxxxxx},
     * 用 {@code admin} 登录命中不到、提示"账号不存在", 系统失去超管入口), 一次性迁移无法自愈。
     * 本方法每次启动兜底, 与 {@link #migrateEmpIdToMF()} 排除超管形成双保险。
     * <p>
     * <b>保守边界</b>(避免误伤/越权): 仅当 username={@code admin} 完全不存在(含软删), 且恰好有 1 个存活
     * 超管时, 才把它恢复为系统账号口径(username=admin, emp_id=NULL); 0 个或多个存活超管属异常态,
     * 只告警不擅动, 交由人工介入。正常态直接返回, 幂等。刻意不打印密码/哈希(日志脱敏)。
     */
    private void reconcileBuiltinAdminAccount() {
        Integer adminExists = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_user WHERE username = ?",
                Integer.class, BuiltinAccounts.ADMIN_USERNAME);
        if (adminExists != null && adminExists > 0) {
            // 已存在 username=admin(含软删): 复活/归一交给一次性迁移的 ensureBuiltinAdminAccount, 此处不介入
            return;
        }
        List<Map<String, Object>> alive = jdbcTemplate.queryForList(
                "SELECT id, username FROM sys_user WHERE LOWER(role) = 'admin' AND deleted = 0 ORDER BY id");
        if (alive.size() != 1) {
            log.error("内置系统管理员账号异常: 无 username={} 的账号且存活超管为 {} 个, 需人工介入(不擅自改动)",
                    BuiltinAccounts.ADMIN_USERNAME, alive.size());
            return;
        }
        long id = ((Number) alive.get(0).get("id")).longValue();
        String staleUsername = String.valueOf(alive.get(0).get("username"));
        jdbcTemplate.update("UPDATE sys_user SET username = ?, emp_id = NULL, updated_by = ? WHERE id = ?",
                BuiltinAccounts.ADMIN_USERNAME, BUILTIN_ADMIN_OPERATOR, id);
        permissionService.evictAll();
        log.warn("内置系统管理员账号被改名({}), 已自愈恢复为 {}: id={}",
                staleUsername, BuiltinAccounts.ADMIN_USERNAME, id);
    }

    /**
     * 存量部门编码迁移: 将所有非 BM 格式编码的部门(含逻辑删除记录)按 id 升序重编号为 BM00001+
     * (对应编号生成规则 dept_code); 已是 BM 格式的记录不变, 重复启动幂等
     */
    private void migrateDeptCodeToBM() {
        List<Long> ids = jdbcTemplate.queryForList(
                "SELECT id FROM sys_department WHERE code NOT REGEXP '^BM[0-9]+$' ORDER BY id", Long.class);
        if (ids.isEmpty()) {
            return;
        }
        Integer maxSeq = jdbcTemplate.queryForObject(
                "SELECT IFNULL(MAX(CAST(SUBSTRING(code, 3) AS UNSIGNED)), 0) FROM sys_department "
                        + "WHERE code REGEXP '^BM[0-9]+$'",
                Integer.class);
        int seq = maxSeq == null ? 0 : maxSeq;
        for (Long id : ids) {
            String code = String.format("BM%05d", ++seq);
            jdbcTemplate.update("UPDATE sys_department SET code = ? WHERE id = ?", code, id);
        }
        log.info("已将 {} 个存量部门编码迁移为 BM 自增格式", ids.size());
    }

    /** 幂等字段迁移: 列不存在时自动 ALTER TABLE (免手动执行 SQL 脚本) */
    private void migrateSchema() {
        addColumnIfAbsent("sys_user", "function_roles",
                "ALTER TABLE sys_user ADD COLUMN function_roles TEXT NULL COMMENT '绑定的功能角色ID JSON数组' AFTER role");
        addColumnIfAbsent("sys_role", "permissions",
                "ALTER TABLE sys_role ADD COLUMN permissions TEXT NULL COMMENT '菜单权限 JSON数组' AFTER description");
        addColumnIfAbsent("sys_user", "department_id",
                "ALTER TABLE sys_user ADD COLUMN department_id BIGINT NULL COMMENT '所在部门ID' AFTER function_roles");
        addColumnIfAbsent("sys_role", "updated_by",
                "ALTER TABLE sys_role ADD COLUMN updated_by VARCHAR(64) NULL COMMENT '最后更新人' AFTER status");
        migrateMenuTable();
        createDepartmentTableIfAbsent();
        addColumnIfAbsent("sys_department", "updated_by",
                "ALTER TABLE sys_department ADD COLUMN updated_by VARCHAR(64) NULL COMMENT '最后更新人' AFTER sort");
        addColumnIfAbsent("sys_department", "name_en",
                "ALTER TABLE sys_department ADD COLUMN name_en VARCHAR(128) NULL COMMENT '部门英文名称' AFTER name");
        createPositionTableIfAbsent();
        addColumnIfAbsent("sys_position", "name_en",
                "ALTER TABLE sys_position ADD COLUMN name_en VARCHAR(128) NULL COMMENT '职位英文名称' AFTER name");
        addColumnIfAbsent("sys_position", "rank",
                "ALTER TABLE sys_position ADD COLUMN `rank` VARCHAR(8) NULL COMMENT '职等 R1~R5' AFTER job_level");
        addColumnIfAbsent("sys_user", "position_id",
                "ALTER TABLE sys_user ADD COLUMN position_id BIGINT NULL COMMENT '职位ID' AFTER department");
        addColumnIfAbsent("sys_user", "job_level",
                "ALTER TABLE sys_user ADD COLUMN job_level VARCHAR(32) NULL COMMENT '职级快照' AFTER position");
        addColumnIfAbsent("sys_user", "position_en",
                "ALTER TABLE sys_user ADD COLUMN position_en VARCHAR(128) NULL COMMENT '职位英文名称快照' AFTER position");
        addColumnIfAbsent("sys_user", "sequence",
                "ALTER TABLE sys_user ADD COLUMN sequence VARCHAR(8) NULL COMMENT '职级序列快照: M=管理 T=技术 P=专业' AFTER position_en");
        addColumnIfAbsent("sys_user", "rank",
                "ALTER TABLE sys_user ADD COLUMN `rank` VARCHAR(8) NULL COMMENT '职等 R1~R5' AFTER job_level");
        addColumnIfAbsent("sys_user", "updated_by",
                "ALTER TABLE sys_user ADD COLUMN updated_by VARCHAR(64) NULL COMMENT '最后更新人' AFTER status");
        backfillUserPositionEn();
        backfillUserSequence();
        migrateRoleMenuTable();
        migrateDepartmentMenuTable();
        createDataAuthorizationTable();
        migrateFinRiskStatusColumn();
        migrateFinRiskReleaseColumns();
        migrateFinRiskSimplifyColumns();
        addColumnIfAbsent("sys_user", "quick_favorites",
                "ALTER TABLE sys_user ADD COLUMN quick_favorites VARCHAR(1024) NULL "
                        + "COMMENT '快捷入口菜单key列表，JSON数组格式' AFTER force_logout_reason");
        // 扩容 quick_favorites 为 TEXT（原 VARCHAR(1024) 在收藏较多时可能截断）
        migrateQuickFavoritesToText();
        addColumnIfAbsent("sys_user", "avatar_url",
                "ALTER TABLE sys_user ADD COLUMN avatar_url VARCHAR(512) NULL "
                        + "COMMENT '用户选中的在线头像URL（IconFont/DiceBear等外部URL）' AFTER avatar");
        // 73_avatar_mediumtext.sql 等效: avatar 字段扩容支持 base64 Data URL
        migrateAvatarMediumText();
        // AI 中心表自动创建 (85/88/68 脚本等效, 幂等)
        migrateAiCenterTables();
        // OA 中心表自动创建 (108 脚本等效, 幂等)
        migrateOaTables();
        // ai_dept_auth_group 新增 description 字段
        addColumnIfAbsent("ai_dept_auth_group", "description",
                "ALTER TABLE ai_dept_auth_group ADD COLUMN description VARCHAR(500) NULL COMMENT '策略描述' AFTER name");
        // 员工详情页: sys_user 新增 18 个基础信息字段
        migrateEmployeeDetailColumns();
        // 员工详情页: 新建紧急联系人 + 职务记录表
        migrateEmployeeDetailTables();
        // EAM 基础数据表自动创建 (118 脚本等效, 幂等)
        migrateEamBasicTables();
        // EAM 验收入库照片字段 (126 脚本等效, 幂等)
        migrateEamInboundPhotos();
        // 菜单种子化与旧权限迁移由 run() 按独立版本调度, 保证顺序: schema → 菜单种子 → 权限迁移
    }

    /** 员工详情页: sys_user 新增 18 个基础信息字段（个人信息/证件信息/通讯信息） */
    private void migrateEmployeeDetailColumns() {
        // 个人信息
        addColumnIfAbsent("sys_user", "nationality",
                "ALTER TABLE sys_user ADD COLUMN nationality VARCHAR(50) DEFAULT NULL COMMENT '国籍'");
        addColumnIfAbsent("sys_user", "ethnicity",
                "ALTER TABLE sys_user ADD COLUMN ethnicity VARCHAR(20) DEFAULT NULL COMMENT '民族'");
        addColumnIfAbsent("sys_user", "birth_date",
                "ALTER TABLE sys_user ADD COLUMN birth_date DATE DEFAULT NULL COMMENT '出生日期'");
        addColumnIfAbsent("sys_user", "marital_status",
                "ALTER TABLE sys_user ADD COLUMN marital_status VARCHAR(10) DEFAULT NULL COMMENT '婚姻状况'");
        addColumnIfAbsent("sys_user", "political_status",
                "ALTER TABLE sys_user ADD COLUMN political_status VARCHAR(20) DEFAULT NULL COMMENT '政治面貌'");
        addColumnIfAbsent("sys_user", "religion",
                "ALTER TABLE sys_user ADD COLUMN religion VARCHAR(20) DEFAULT NULL COMMENT '宗教信仰'");
        // 证件信息
        addColumnIfAbsent("sys_user", "id_type",
                "ALTER TABLE sys_user ADD COLUMN id_type VARCHAR(30) DEFAULT NULL COMMENT '证件类型'");
        addColumnIfAbsent("sys_user", "id_number",
                "ALTER TABLE sys_user ADD COLUMN id_number VARCHAR(50) DEFAULT NULL COMMENT '证件号码'");
        addColumnIfAbsent("sys_user", "id_address",
                "ALTER TABLE sys_user ADD COLUMN id_address VARCHAR(200) DEFAULT NULL COMMENT '证件地址'");
        addColumnIfAbsent("sys_user", "household_type",
                "ALTER TABLE sys_user ADD COLUMN household_type VARCHAR(30) DEFAULT NULL COMMENT '户籍类型'");
        addColumnIfAbsent("sys_user", "household_location",
                "ALTER TABLE sys_user ADD COLUMN household_location VARCHAR(100) DEFAULT NULL COMMENT '户籍所在地'");
        addColumnIfAbsent("sys_user", "native_place",
                "ALTER TABLE sys_user ADD COLUMN native_place VARCHAR(100) DEFAULT NULL COMMENT '籍贯'");
        // 通讯信息
        addColumnIfAbsent("sys_user", "address_country",
                "ALTER TABLE sys_user ADD COLUMN address_country VARCHAR(50) DEFAULT NULL COMMENT '住址-国家'");
        addColumnIfAbsent("sys_user", "address_city",
                "ALTER TABLE sys_user ADD COLUMN address_city VARCHAR(50) DEFAULT NULL COMMENT '住址-城市'");
        addColumnIfAbsent("sys_user", "address_detail",
                "ALTER TABLE sys_user ADD COLUMN address_detail VARCHAR(300) DEFAULT NULL COMMENT '住址-详细地址'");
    }

    /** 钉钉企业内部应用 (163 脚本等效): sys_user 补 dingtalk_user_id 列 + sys_config 应用配置种子, 幂等 */
    private void migrateDingTalkAppSignature() {
        // 空库自愈：38_sys_config.sql 为参考脚本，应用启动必须先保证 key-value 配置表存在。
        ensureSysConfigTable();
        // 1) sys_user 增加 dingtalk_user_id（员工与钉钉账号绑定, 领用签署等工作通知定向推送用）
        addColumnIfAbsent("sys_user", "dingtalk_user_id",
                "ALTER TABLE sys_user ADD COLUMN dingtalk_user_id VARCHAR(64) DEFAULT NULL "
                        + "COMMENT '钉钉用户ID（工作通知定向推送用）' AFTER native_place");
        // 2) sys_config 钉钉企业内部应用配置键（值留空, 管理员按需填写真实值）
        jdbcTemplate.update("INSERT INTO sys_config (config_key, config_value, description, created_at, updated_at) "
                + "SELECT k.ck, k.cv, k.cd, NOW(), NOW() FROM ( "
                + "SELECT 'dingtalk_app_key' AS ck, '' AS cv, '钉钉企业内部应用 AppKey' AS cd UNION ALL "
                + "SELECT 'dingtalk_app_secret', '', '钉钉企业内部应用 AppSecret' UNION ALL "
                + "SELECT 'dingtalk_agent_id', '', '钉钉企业内部应用 AgentId（发送工作通知使用）' UNION ALL "
                + "SELECT 'dingtalk_notify_base_url', '', '钉钉签署链接跳转的前端基础地址（如 https://admin.example.com）' "
                + ") k WHERE NOT EXISTS (SELECT 1 FROM sys_config sc WHERE sc.config_key = k.ck)");
        // 3) 钉钉签署令牌签名密钥（HMAC）, 仅首次插入时随机生成
        Integer tokenSecretCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_config WHERE config_key = 'dingtalk_sign_token_secret'", Integer.class);
        if (tokenSecretCount == null || tokenSecretCount == 0) {
            jdbcTemplate.update("INSERT INTO sys_config (config_key, config_value, description, created_at, updated_at) "
                    + "VALUES ('dingtalk_sign_token_secret', SHA2(CONCAT(RAND(), UUID(), NOW()), 256), "
                    + "'领用签署链接令牌签名密钥（勿外泄）', NOW(), NOW())");
        }
    }

    /** 员工详情页: 新建 emp_emergency_contact + emp_position_record 表 */
    private void migrateEmployeeDetailTables() {
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS emp_emergency_contact ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "user_id BIGINT NOT NULL COMMENT '关联 sys_user.id', "
                        + "name VARCHAR(50) NOT NULL COMMENT '联系人姓名', "
                        + "phone VARCHAR(30) NOT NULL COMMENT '联系电话', "
                        + "relation VARCHAR(30) NOT NULL COMMENT '关系', "
                        + "created_by VARCHAR(50) DEFAULT NULL COMMENT '创建人', "
                        + "updated_by VARCHAR(50) DEFAULT NULL COMMENT '更新人', "
                        + "deleted INT NOT NULL DEFAULT 0 COMMENT '逻辑删除', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "INDEX idx_user_id (user_id)"
                        + ") COMMENT='员工紧急联系人'");
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS emp_position_record ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "user_id BIGINT NOT NULL COMMENT '关联 sys_user.id', "
                        + "effective_date DATE NOT NULL COMMENT '生效日期', "
                        + "effective_seq INT NOT NULL DEFAULT 0 COMMENT '生效序号', "
                        + "operation VARCHAR(20) NOT NULL COMMENT '操作类型', "
                        + "reason VARCHAR(200) DEFAULT NULL COMMENT '变动原因', "
                        + "service_dept VARCHAR(100) DEFAULT NULL COMMENT '服务部门', "
                        + "sequence_type VARCHAR(10) DEFAULT NULL COMMENT '职级序列', "
                        + "position_level VARCHAR(10) DEFAULT NULL COMMENT '职级', "
                        + "rank_code VARCHAR(10) DEFAULT NULL COMMENT '职等', "
                        + "company VARCHAR(100) DEFAULT NULL COMMENT '任职公司', "
                        + "employee_category VARCHAR(30) DEFAULT NULL COMMENT '员工类别', "
                        + "work_system VARCHAR(20) DEFAULT NULL COMMENT '工时制', "
                        + "position_name VARCHAR(100) DEFAULT NULL COMMENT '职位', "
                        + "direct_superior VARCHAR(50) DEFAULT NULL COMMENT '直属上级', "
                        + "mentor VARCHAR(50) DEFAULT NULL COMMENT '导师', "
                        + "work_country VARCHAR(50) DEFAULT NULL COMMENT '工作国家', "
                        + "work_city VARCHAR(50) DEFAULT NULL COMMENT '工作城市', "
                        + "office_address VARCHAR(200) DEFAULT NULL COMMENT '办公地址', "
                        + "contract_location VARCHAR(100) DEFAULT NULL COMMENT '合同签订地', "
                        + "created_by VARCHAR(50) DEFAULT NULL, "
                        + "updated_by VARCHAR(50) DEFAULT NULL, "
                        + "deleted INT NOT NULL DEFAULT 0, "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "INDEX idx_user_id (user_id), "
                        + "INDEX idx_user_seq (user_id, effective_seq)"
                        + ") COMMENT='员工职务记录'");
        log.info("员工详情页表结构就绪: emp_emergency_contact + emp_position_record");
    }

    /** 员工费用信息表自动创建: 收入项 / 扣除项 / 薪资配置（幂等, 164 脚本等效, 每次启动直接执行） */
    private void migrateEmployeeSalaryTables() {
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS emp_salary_income ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "user_id BIGINT NOT NULL COMMENT '关联 sys_user.id', "
                        + "name VARCHAR(50) NOT NULL COMMENT '项目名称', "
                        + "amount DECIMAL(12,2) NOT NULL DEFAULT 0 COMMENT '金额(元)', "
                        + "type VARCHAR(10) NOT NULL DEFAULT 'fixed' COMMENT '类型(fixed=固定,variable=浮动)', "
                        + "remark VARCHAR(200) DEFAULT NULL COMMENT '备注', "
                        + "created_by VARCHAR(50) DEFAULT NULL, "
                        + "updated_by VARCHAR(50) DEFAULT NULL, "
                        + "deleted INT NOT NULL DEFAULT 0, "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "INDEX idx_user_id (user_id)"
                        + ") COMMENT='员工费用信息-收入项'");
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS emp_salary_deduction ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "user_id BIGINT NOT NULL COMMENT '关联 sys_user.id', "
                        + "name VARCHAR(50) NOT NULL COMMENT '项目名称', "
                        + "rate DECIMAL(5,2) NOT NULL DEFAULT 0 COMMENT '费率(百分比)', "
                        + "amount DECIMAL(12,2) NOT NULL DEFAULT 0 COMMENT '金额(元)', "
                        + "remark VARCHAR(200) DEFAULT NULL COMMENT '备注', "
                        + "created_by VARCHAR(50) DEFAULT NULL, "
                        + "updated_by VARCHAR(50) DEFAULT NULL, "
                        + "deleted INT NOT NULL DEFAULT 0, "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "INDEX idx_user_id (user_id)"
                        + ") COMMENT='员工费用信息-扣除项'");
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS emp_salary_config ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "user_id BIGINT NOT NULL COMMENT '关联 sys_user.id', "
                        + "salary_structure VARCHAR(30) DEFAULT NULL COMMENT '薪资结构', "
                        + "payment_method VARCHAR(20) DEFAULT NULL COMMENT '发薪方式', "
                        + "pay_day INT DEFAULT NULL COMMENT '发薪日(1~31)', "
                        + "bank_name VARCHAR(100) DEFAULT NULL COMMENT '开户银行', "
                        + "bank_account VARCHAR(50) DEFAULT NULL COMMENT '银行账号', "
                        + "tax_city VARCHAR(50) DEFAULT NULL COMMENT '纳税城市', "
                        + "created_by VARCHAR(50) DEFAULT NULL, "
                        + "updated_by VARCHAR(50) DEFAULT NULL, "
                        + "deleted INT NOT NULL DEFAULT 0, "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "UNIQUE KEY uk_user_id (user_id)"
                        + ") COMMENT='员工费用信息-薪资配置'");
        log.info("员工费用信息表结构就绪: emp_salary_income + emp_salary_deduction + emp_salary_config");
    }

    /** EAM 基础数据表自动创建: 资产分类 / 所属品牌库 / 产品型号库 / 仓库位置 / 供应商（幂等） */
    private void migrateEamBasicTables() {
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_category ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "code VARCHAR(64) NOT NULL COMMENT '分类编码', "
                        + "name VARCHAR(100) NOT NULL COMMENT '分类名称', "
                        + "parent_id BIGINT NOT NULL DEFAULT 0 COMMENT '父级ID,0为顶级', "
                        + "status VARCHAR(16) NOT NULL DEFAULT 'enabled' COMMENT 'enabled/disabled', "
                        + "param_template JSON DEFAULT NULL COMMENT '参数模板JSON', "
                        + "sort INT NOT NULL DEFAULT 0 COMMENT '排序', "
                        + "remark VARCHAR(500) DEFAULT '' COMMENT '备注', "
                        + "updated_by VARCHAR(64) DEFAULT '' COMMENT '最后更新人', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "UNIQUE KEY uk_code (code), "
                        + "KEY idx_parent_id (parent_id), "
                        + "KEY idx_status (status)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='资产分类'");

        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_brand ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "category_code VARCHAR(64) NOT NULL COMMENT '所属分类编码', "
                        + "brand_zh VARCHAR(100) NOT NULL COMMENT '所属品牌中文', "
                        + "brand_en VARCHAR(100) DEFAULT '' COMMENT '所属品牌英文', "
                        + "brand_logo VARCHAR(500) DEFAULT '' COMMENT '所属品牌LOGO URL', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_by VARCHAR(64) DEFAULT '' COMMENT '最后更新人', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "KEY idx_category_code (category_code)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='所属品牌库'");

        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_model ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "category_code VARCHAR(64) NOT NULL COMMENT '所属分类编码', "
                        + "brand_id BIGINT NOT NULL DEFAULT 0 COMMENT '所属所属品牌ID', "
                        + "brand_zh VARCHAR(100) DEFAULT '' COMMENT '所属品牌中文(冗余)', "
                        + "brand_en VARCHAR(100) DEFAULT '' COMMENT '所属品牌英文(冗余)', "
                        + "brand_logo VARCHAR(500) DEFAULT '' COMMENT '所属品牌LOGO(冗余)', "
                        + "model_no VARCHAR(100) DEFAULT '' COMMENT '产品型号编码', "
                        + "name VARCHAR(200) NOT NULL COMMENT '产品名称', "
                        + "unit VARCHAR(32) NOT NULL DEFAULT '台' COMMENT '计量单位', "
                        + "ref_price DECIMAL(14,2) DEFAULT 0 COMMENT '参考单价', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_by VARCHAR(64) DEFAULT '' COMMENT '最后更新人', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "KEY idx_category_code (category_code), "
                        + "KEY idx_brand_id (brand_id), "
                        + "KEY idx_name (name)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='产品型号库'");

        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_location ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "code VARCHAR(64) NOT NULL COMMENT '位置编码', "
                        + "name VARCHAR(100) NOT NULL COMMENT '位置名称', "
                        + "parent_id BIGINT NOT NULL DEFAULT 0 COMMENT '父级ID,0为顶级', "
                        + "type VARCHAR(16) NOT NULL DEFAULT 'warehouse' COMMENT 'warehouse/floor/room', "
                        + "sort INT NOT NULL DEFAULT 0 COMMENT '排序', "
                        + "address VARCHAR(500) DEFAULT '' COMMENT '地址', "
                        + "remark VARCHAR(500) DEFAULT '' COMMENT '备注', "
                        + "updated_by VARCHAR(64) DEFAULT '' COMMENT '最后更新人', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "UNIQUE KEY uk_code (code), "
                        + "KEY idx_parent_id (parent_id), "
                        + "KEY idx_type (type)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='仓库/存放位置'");

        log.info("EAM 基础数据表就绪: biz_eam_category + biz_eam_brand + biz_eam_model + biz_eam_location");
    }

    /** 140 脚本等效: 仓库维护重构——补充省/市/区字段 (每次启动幂等检查, 不受 V_SCHEMA 版本门控) */
    private void migrateEamLocationColumns() {
        Integer tableCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'biz_eam_location'",
                Integer.class);
        if (tableCount == null || tableCount == 0) return;
        addColumnIfAbsent("biz_eam_location", "province",
                "ALTER TABLE biz_eam_location ADD COLUMN province VARCHAR(64) DEFAULT '' COMMENT '省份（如：广东省）' AFTER type");
        addColumnIfAbsent("biz_eam_location", "city",
                "ALTER TABLE biz_eam_location ADD COLUMN city VARCHAR(64) DEFAULT '' COMMENT '城市（如：珠海市）' AFTER province");
        addColumnIfAbsent("biz_eam_location", "district",
                "ALTER TABLE biz_eam_location ADD COLUMN district VARCHAR(64) DEFAULT '' COMMENT '区县（如：香洲区）' AFTER city");
    }

    /**
     * EAM 采购/入库/资产台账/配件配置表自动创建 (117/141/142/143 脚本等效, 幂等)
     * 包含: 采购申请、采购订单、订单明细、入库批次、批次明细、资产台账、分类配件
     */
    private void migrateEamPurchaseInboundTables() {
        // 1. 采购申请
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_purchase_request ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "req_no VARCHAR(32) NOT NULL COMMENT '申请编号', "
                        + "flow_no VARCHAR(32) DEFAULT NULL COMMENT '关联OA流程编号', "
                        + "title VARCHAR(200) NOT NULL COMMENT '申请标题', "
                        + "department VARCHAR(100) NOT NULL DEFAULT '' COMMENT '申请部门', "
                        + "department_id BIGINT DEFAULT NULL COMMENT '申请部门ID', "
                        + "applicant VARCHAR(64) NOT NULL COMMENT '申请人', "
                        + "applicant_emp_id VARCHAR(32) DEFAULT '' COMMENT '申请人工号', "
                        + "reason VARCHAR(500) NOT NULL DEFAULT '' COMMENT '采购事由', "
                        + "budget DECIMAL(14,2) DEFAULT 0 COMMENT '预算金额', "
                        + "brand TINYINT DEFAULT NULL COMMENT '所属品牌：1=闪蜂,2=mFood', "
                        + "status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT 'pending/approved/rejected', "
                        + "order_id BIGINT DEFAULT NULL COMMENT '审批通过后生成的采购订单ID', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "UNIQUE KEY uk_req_no (req_no), "
                        + "KEY idx_flow_no (flow_no), "
                        + "KEY idx_status (status)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='采购申请'");
        // 144 脚本等效：已有表补 brand 列
        addColumnIfAbsent("biz_eam_purchase_request", "brand",
                "ALTER TABLE biz_eam_purchase_request ADD COLUMN brand TINYINT DEFAULT NULL COMMENT '所属品牌：1=闪蜂,2=mFood' AFTER budget");

        // 8. 供应商（编码系统自动生成: CGSJ + 6位全局自增，规则见 sys_biz_seq_rule.eam_supplier_code）
        jdbcTemplate.execute(
"CREATE TABLE IF NOT EXISTS biz_eam_supplier ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "code VARCHAR(32) NOT NULL COMMENT '供应商编码（系统自动生成，格式 CGSJ + 6位自增数字，如 CGSJ000001）', "
                        + "name VARCHAR(200) NOT NULL COMMENT '供应商名称', "
                        + "contact_person VARCHAR(100) DEFAULT '' COMMENT '联系人', "
                        + "contact_phone VARCHAR(64) DEFAULT '' COMMENT '联系电话', "
                        + "bank_name VARCHAR(200) DEFAULT '' COMMENT '开户银行', "
                        + "bank_account VARCHAR(64) DEFAULT '' COMMENT '银行账号', "
                        + "remark VARCHAR(500) DEFAULT '' COMMENT '备注', "
                        + "status VARCHAR(16) NOT NULL DEFAULT 'enabled' COMMENT '状态：enabled/disabled', "
                        + "updated_by VARCHAR(64) DEFAULT '' COMMENT '最后更新人', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "UNIQUE KEY uk_supplier_code (code), "
                        + "KEY idx_supplier_status (status)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='供应商管理'");
        log.info("已自动创建供应商表 biz_eam_supplier");

        // 9. 供应商联系人（一个供应商可配置多个联系人）
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_supplier_contact ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "supplier_id BIGINT NOT NULL COMMENT '关联供应商ID', "
                        + "contact_name VARCHAR(100) NOT NULL COMMENT '联系人姓名', "
                        + "contact_phone VARCHAR(64) DEFAULT NULL COMMENT '联系电话', "
                        + "status VARCHAR(16) DEFAULT 'enabled' COMMENT '状态：enabled/disabled', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "deleted TINYINT DEFAULT 0, "
                        + "KEY idx_contact_supplier (supplier_id), "
                        + "KEY idx_contact_status (status)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='供应商联系人'");
        log.info("已自动创建供应商联系人表 biz_eam_supplier_contact");

        // 2. 采购订单 (含 139 brand + 134 contact_phone)
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_purchase_order ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "po_no VARCHAR(32) NOT NULL COMMENT '订单编号', "
                        + "req_id BIGINT DEFAULT 0 COMMENT '关联采购申请ID', "
                        + "supplier VARCHAR(200) NOT NULL DEFAULT '' COMMENT '供应商', "
                        + "amount DECIMAL(14,2) DEFAULT 0 COMMENT '订单金额', "
                        + "confirmed_amount DECIMAL(14,2) DEFAULT NULL COMMENT '实际成交金额', "
                        + "delivery_date VARCHAR(32) DEFAULT '' COMMENT '预计交货日期', "
                        + "purchaser VARCHAR(64) DEFAULT '' COMMENT '采购经办人', "
                        + "department VARCHAR(100) DEFAULT '' COMMENT '服务部门', "
                        + "brand TINYINT DEFAULT NULL COMMENT '所属品牌：1=闪蜂,2=mFood', "
                        + "remark VARCHAR(500) DEFAULT '' COMMENT '采购事由/备注', "
                        + "tracking_no VARCHAR(64) DEFAULT '' COMMENT '快递单号', "
                        + "contact VARCHAR(64) DEFAULT '' COMMENT '供应商联络人', "
                        + "contact_phone VARCHAR(64) DEFAULT NULL COMMENT '供应商联络人电话', "
                        + "order_date VARCHAR(32) DEFAULT '' COMMENT '下单日期', "
                        + "exec_status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT 'pending/purchasing/completed', "
                        + "status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT '验收状态', "
                        + "accepted_qty INT DEFAULT 0 COMMENT '已验收总数', "
                        + "return_qty INT DEFAULT 0 COMMENT '退货总数', "
                        + "exchange_qty INT DEFAULT 0 COMMENT '换货总数', "
                        + "concession_qty INT DEFAULT 0 COMMENT '让步接收总数', "
                        + "supplier_groups JSON DEFAULT NULL COMMENT '供应商分组JSON', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_by VARCHAR(64) DEFAULT '' COMMENT '最后更新人', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "UNIQUE KEY uk_po_no (po_no), "
                        + "KEY idx_req_id (req_id), "
                        + "KEY idx_exec_status (exec_status), "
                        + "KEY idx_status (status)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='采购订单'");
        // 134/139 脚本等效：已有表补 contact_phone / brand 列
        addColumnIfAbsent("biz_eam_purchase_order", "contact_phone",
                "ALTER TABLE biz_eam_purchase_order ADD COLUMN contact_phone VARCHAR(64) DEFAULT NULL COMMENT '供应商联络人电话' AFTER contact");
        addColumnIfAbsent("biz_eam_purchase_order", "brand",
                "ALTER TABLE biz_eam_purchase_order ADD COLUMN brand TINYINT DEFAULT NULL COMMENT '所属品牌：1=闪蜂,2=mFood' AFTER department");

        // 3. 采购订单明细
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_purchase_order_item ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "order_id BIGINT NOT NULL COMMENT '所属订单ID', "
                        + "group_id VARCHAR(64) DEFAULT '' COMMENT '所属供应商分组ID', "
                        + "model_id BIGINT DEFAULT NULL COMMENT '资产型号ID', "
                        + "model_name VARCHAR(200) DEFAULT '' COMMENT '资产名称', "
                        + "category_id BIGINT DEFAULT NULL COMMENT '分类ID', "
                        + "category_name VARCHAR(100) DEFAULT '' COMMENT '分类名称', "
                        + "category_code VARCHAR(64) DEFAULT '' COMMENT '分类编码', "
                        + "brand_id BIGINT DEFAULT NULL COMMENT '品牌ID', "
                        + "brand_name VARCHAR(100) DEFAULT '' COMMENT '品牌名称', "
                        + "params JSON DEFAULT NULL COMMENT '参数信息JSON', "
                        + "purchase_type VARCHAR(16) DEFAULT 'purchase' COMMENT 'purchase/lease', "
                        + "qty INT NOT NULL DEFAULT 1 COMMENT '数量', "
                        + "price DECIMAL(14,2) DEFAULT 0 COMMENT '参考单价', "
                        + "confirmed_price DECIMAL(14,2) DEFAULT NULL COMMENT '成交单价', "
                        + "received_qty INT NOT NULL DEFAULT 0 COMMENT '已验收数量', "
                        + "sort_order INT DEFAULT 0, "
                        + "KEY idx_order_id (order_id), "
                        + "KEY idx_group_id (group_id)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='采购订单明细'");

        // 4. 验收入库批次 (含 141 brand)
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_inbound_batch ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "batch_no VARCHAR(32) NOT NULL COMMENT '批次编号', "
                        + "po_id BIGINT NOT NULL COMMENT '关联采购订单ID', "
                        + "po_no VARCHAR(32) NOT NULL COMMENT '采购订单号', "
                        + "brand TINYINT DEFAULT NULL COMMENT '所属品牌：1=闪蜂,2=mFood', "
                        + "inbound_date VARCHAR(32) NOT NULL COMMENT '验收日期', "
                        + "operator VARCHAR(64) NOT NULL DEFAULT '' COMMENT '操作人', "
                        + "total_qty INT NOT NULL DEFAULT 0 COMMENT '入库总数', "
                        + "accepted_qty INT NOT NULL DEFAULT 0 COMMENT '已验收数量', "
                        + "pending_qty INT NOT NULL DEFAULT 0 COMMENT '未验收数量', "
                        + "return_qty INT DEFAULT 0 COMMENT '退货数量', "
                        + "exchange_qty INT DEFAULT 0 COMMENT '换货数量', "
                        + "concession_qty INT DEFAULT 0 COMMENT '让步接收数量', "
                        + "purchase_reason VARCHAR(500) DEFAULT '' COMMENT '采购事由', "
                        + "remark VARCHAR(500) DEFAULT '' COMMENT '备注', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_by VARCHAR(64) DEFAULT '' COMMENT '最后更新人', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "UNIQUE KEY uk_batch_no (batch_no), "
                        + "KEY idx_po_id (po_id)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='验收入库批次'");

        // 5. 验收入库批次明细 (含 121 disposition/reject_reason + 126 photos + 141 accessories)
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_inbound_batch_item ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "batch_id BIGINT NOT NULL COMMENT '所属批次ID', "
                        + "model_id BIGINT NOT NULL COMMENT '资产型号ID', "
                        + "model_name VARCHAR(200) DEFAULT '' COMMENT '资产名称', "
                        + "qty INT NOT NULL DEFAULT 1 COMMENT '验收数量', "
                        + "location_id BIGINT DEFAULT NULL COMMENT '存放位置ID', "
                        + "asset_nos JSON DEFAULT NULL COMMENT '生成的资产编号列表JSON', "
                        + "disposition VARCHAR(16) DEFAULT NULL COMMENT '验收处置方式', "
                        + "reject_reason VARCHAR(500) DEFAULT NULL COMMENT '验收不通过原因', "
                        + "photos JSON DEFAULT NULL COMMENT '验收照片JSON数组', "
                        + "accessories JSON DEFAULT NULL COMMENT '配件清单JSON数组', "
                        + "sort_order INT DEFAULT 0, "
                        + "KEY idx_batch_id (batch_id)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='验收入库批次明细'");

        // 6. 资产台账 (含 141 images)
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_asset ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "asset_no VARCHAR(64) NOT NULL COMMENT '资产编号', "
                        + "asset_name VARCHAR(200) NOT NULL DEFAULT '' COMMENT '资产名称', "
                        + "asset_type VARCHAR(100) DEFAULT '' COMMENT '资产分类名称', "
                        + "category_id BIGINT DEFAULT NULL COMMENT '分类ID', "
                        + "category_code VARCHAR(64) DEFAULT '' COMMENT '分类编码', "
                        + "brand VARCHAR(100) DEFAULT '' COMMENT '品牌', "
                        + "brand_id BIGINT DEFAULT NULL COMMENT '品牌ID', "
                        + "model_id BIGINT DEFAULT NULL COMMENT '型号ID', "
                        + "params JSON DEFAULT NULL COMMENT '参数信息JSON', "
                        + "images LONGTEXT DEFAULT NULL COMMENT '资产照片', "
                        + "unit VARCHAR(32) DEFAULT '' COMMENT '单位', "
                        + "purchase_value DECIMAL(14,2) DEFAULT 0 COMMENT '购买价值', "
                        + "purchase_date VARCHAR(32) DEFAULT '' COMMENT '购买日期', "
                        + "purchase_type VARCHAR(16) DEFAULT 'purchase' COMMENT 'purchase/lease', "
                        + "source VARCHAR(16) DEFAULT '' COMMENT '来源', "
                        + "company VARCHAR(100) DEFAULT '' COMMENT '所属公司', "
                        + "location VARCHAR(200) DEFAULT '' COMMENT '存放地点名称', "
                        + "location_id BIGINT DEFAULT NULL COMMENT '存放位置ID', "
                        + "department VARCHAR(100) DEFAULT '' COMMENT '归属部门', "
                        + "user_name VARCHAR(64) DEFAULT '' COMMENT '使用人', "
                        + "status VARCHAR(16) DEFAULT 'idle' COMMENT 'idle/in_use/in_repair/scrapped', "
                        + "hold_type VARCHAR(16) DEFAULT '' COMMENT 'owned/borrowed', "
                        + "order_id BIGINT DEFAULT NULL COMMENT '关联采购订单ID', "
                        + "batch_id BIGINT DEFAULT NULL COMMENT '关联入库批次ID', "
                        + "company_brand TINYINT DEFAULT NULL COMMENT '所属品牌：1=闪蜂(TB), 2=mFood(MF)', "
                        + "remark VARCHAR(500) DEFAULT '' COMMENT '备注', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_by VARCHAR(64) DEFAULT '' COMMENT '最后更新人', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "UNIQUE KEY uk_asset_no (asset_no), "
                        + "KEY idx_category_code (category_code), "
                        + "KEY idx_model_id (model_id), "
                        + "KEY idx_status (status)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='资产台账'");

        // 7. 分类配件配置 (含 143 status)
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_category_accessory ("
                        + "id BIGINT NOT NULL AUTO_INCREMENT COMMENT '主键ID', "
                        + "category_code VARCHAR(32) NOT NULL COMMENT '所属分类编码', "
                        + "name VARCHAR(64) NOT NULL COMMENT '配件名称', "
                        + "default_qty INT NOT NULL DEFAULT 1 COMMENT '默认数量', "
                        + "sort INT NOT NULL DEFAULT 0 COMMENT '排序', "
                        + "status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=启用,0=停用', "
                        + "created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                        + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '最后更新人', "
                        + "updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最后更新时间', "
                        + "deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除', "
                        + "PRIMARY KEY (id), "
                        + "KEY idx_eca_category_code (category_code)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='EAM分类配件配置表'");

        // PR-2/PR-3 新增列随版本递增重跑（addColumnIfAbsent 幂等）
        versionTracker.applyOnce("eam:asset-ledger-v1.1", () -> {
            addColumnIfAbsent("biz_eam_asset", "lease_company", "ALTER TABLE biz_eam_asset ADD COLUMN lease_company VARCHAR(200) DEFAULT NULL COMMENT '租借公司'");
            addColumnIfAbsent("biz_eam_asset", "images", "ALTER TABLE biz_eam_asset ADD COLUMN images LONGTEXT DEFAULT NULL COMMENT '资产照片'");
            addColumnIfAbsent("biz_eam_asset", "usage_date", "ALTER TABLE biz_eam_asset ADD COLUMN usage_date VARCHAR(32) DEFAULT NULL COMMENT '使用日期'");
            addColumnIfAbsent("biz_eam_asset", "scrap_time", "ALTER TABLE biz_eam_asset ADD COLUMN scrap_time VARCHAR(32) DEFAULT NULL COMMENT '报废日期'");
            addColumnIfAbsent("biz_eam_asset", "rental_cost", "ALTER TABLE biz_eam_asset ADD COLUMN rental_cost DECIMAL(14,2) DEFAULT NULL COMMENT '租赁费用'");
            addColumnIfAbsent("biz_eam_asset", "rental_period", "ALTER TABLE biz_eam_asset ADD COLUMN rental_period JSON DEFAULT NULL COMMENT '租赁起止日期'");
            addColumnIfAbsent("biz_eam_inbound_batch", "brand", "ALTER TABLE biz_eam_inbound_batch ADD COLUMN brand TINYINT DEFAULT NULL COMMENT '所属品牌'");
            addColumnIfAbsent("biz_eam_inbound_batch_item", "disposition", "ALTER TABLE biz_eam_inbound_batch_item ADD COLUMN disposition VARCHAR(16) DEFAULT NULL COMMENT '验收处置'");
            addColumnIfAbsent("biz_eam_inbound_batch_item", "reject_reason", "ALTER TABLE biz_eam_inbound_batch_item ADD COLUMN reject_reason VARCHAR(500) DEFAULT NULL COMMENT '不通过原因'");
            addColumnIfAbsent("biz_eam_inbound_batch_item", "photos", "ALTER TABLE biz_eam_inbound_batch_item ADD COLUMN photos JSON DEFAULT NULL COMMENT '验收照片'");
            addColumnIfAbsent("biz_eam_inbound_batch_item", "accessories", "ALTER TABLE biz_eam_inbound_batch_item ADD COLUMN accessories JSON DEFAULT NULL COMMENT '配件清单'");
            addColumnIfAbsent("biz_eam_inbound_batch_item", "order_item_id", "ALTER TABLE biz_eam_inbound_batch_item ADD COLUMN order_item_id BIGINT DEFAULT NULL COMMENT '采购明细ID'");
            addColumnIfAbsent("biz_eam_inbound_batch_item", "group_id", "ALTER TABLE biz_eam_inbound_batch_item ADD COLUMN group_id VARCHAR(64) DEFAULT NULL COMMENT '供应商分组快照'");
            addColumnIfAbsent("biz_eam_inbound_batch_item", "inbound_date", "ALTER TABLE biz_eam_inbound_batch_item ADD COLUMN inbound_date VARCHAR(32) DEFAULT NULL COMMENT '分组验收日期'");
            addColumnIfAbsent("biz_eam_inbound_batch_item", "location_name", "ALTER TABLE biz_eam_inbound_batch_item ADD COLUMN location_name VARCHAR(200) DEFAULT NULL COMMENT '存放位置快照'");
            // PR-2: 入庫批次實際生成資產數（反規範化，讀時 O(1)）
            addColumnIfAbsent("biz_eam_inbound_batch", "generated_asset_count", "ALTER TABLE biz_eam_inbound_batch ADD COLUMN generated_asset_count INT DEFAULT 0 COMMENT '实际生成资产数'");
            // PR-2: 採購明細級終態跟蹤（退貨終態扣減待驗收；換貨在途標記）
            addColumnIfAbsent("biz_eam_purchase_order_item", "returned_qty", "ALTER TABLE biz_eam_purchase_order_item ADD COLUMN returned_qty INT NOT NULL DEFAULT 0 COMMENT '累计退货数量(终态)'");
            addColumnIfAbsent("biz_eam_purchase_order_item", "exchanged_qty", "ALTER TABLE biz_eam_purchase_order_item ADD COLUMN exchanged_qty INT NOT NULL DEFAULT 0 COMMENT '累计换货在途数量'");
            // PR-3: 換貨二次發貨跟蹤
            addColumnIfAbsent("biz_eam_inbound_batch_item", "exchange_tracking_no", "ALTER TABLE biz_eam_inbound_batch_item ADD COLUMN exchange_tracking_no VARCHAR(64) DEFAULT NULL COMMENT '换货二次发货物流单号'");
            addColumnIfAbsent("biz_eam_inbound_batch_item", "exchange_expected_date", "ALTER TABLE biz_eam_inbound_batch_item ADD COLUMN exchange_expected_date VARCHAR(32) DEFAULT NULL COMMENT '换货预计到货日'");
            addColumnIfAbsent("biz_eam_inbound_batch_item", "exchange_status", "ALTER TABLE biz_eam_inbound_batch_item ADD COLUMN exchange_status VARCHAR(16) DEFAULT NULL COMMENT '换货状态:pending/shipped/received/closed'");
            addColumnIfAbsent("biz_eam_inbound_batch_item", "followup_batch_id", "ALTER TABLE biz_eam_inbound_batch_item ADD COLUMN followup_batch_id BIGINT DEFAULT NULL COMMENT '二次验收生成的批次ID'");
        });

        // 參數類型補充 description 列：前端參數庫表單/列表已收集並展示描述，
        // 但後端實體與建表 SQL 缺失該列，導致用戶填寫的描述被靜默丟棄（數據丟失）。
        versionTracker.applyOnce("eam:param-type-description-v1", () -> {
            addColumnIfAbsent("biz_eam_param_type", "description", "ALTER TABLE biz_eam_param_type ADD COLUMN description VARCHAR(500) DEFAULT NULL COMMENT '参数描述'");
        });

        // 148: 资产编号规则重构——company_brand 列 + 分类编码迁移
        versionTracker.applyOnce("eam:asset-code-rule-v1", () -> {
            migrateAssetCodeRule();
        });

        // 148-v2: 分类编码二次迁移（中间格式 01-01 → 最终格式 0101）
        versionTracker.applyOnce("eam:cat-code-dash-v2", () -> {
            migrateCategoryCodeDashRemoval();
        });

        // 153: 舊資產編號遷移至新格式（FA... → TB-ZH-0101-0001）
        // v2: 先補填 company_brand 再遷移編號
        versionTracker.applyOnce("eam:asset-no-migrate-v2", () -> {
            migrateOldAssetNo();
        });

        // PR-2: 歷史批次 generated_asset_count 回填（按資產台賬 batch_id 計數）
        try {
            jdbcTemplate.update("UPDATE biz_eam_inbound_batch b SET b.generated_asset_count = "
                    + "(SELECT COUNT(*) FROM biz_eam_asset a WHERE a.batch_id = b.id) "
                    + "WHERE b.generated_asset_count IS NULL OR b.generated_asset_count = 0");
        } catch (Exception e) {
            log.warn("回填 generated_asset_count 失敗（可忽略）: {}", e.getMessage());
        }

        log.info("EAM 采购/入库/资产台账/配件配置表就绪");
    }

    /**
     * 149 脚本等效: 公司品牌配置表 sys_company_brand（幂等建表 + 种子数据）
     * 品牌编码/标签从后端表动态加载，前端不再硬编码
     */
    private void migrateCompanyBrandTable() {
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS sys_company_brand ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "code VARCHAR(20) NOT NULL COMMENT '品牌编码（用于资产编号前缀，如 TB/MF）', "
                        + "label_zh VARCHAR(100) NOT NULL COMMENT '品牌中文名称', "
                        + "label_en VARCHAR(100) DEFAULT '' COMMENT '品牌英文名称', "
                        + "sort_order INT NOT NULL DEFAULT 0 COMMENT '排序号', "
                        + "status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=启用 0=停用', "
                        + "remark VARCHAR(500) DEFAULT '' COMMENT '备注', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_by VARCHAR(64) DEFAULT '' COMMENT '最后更新人', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "UNIQUE KEY uk_code (code)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='公司品牌配置表'");

        // 种子数据（INSERT IGNORE 幂等）
        try {
            jdbcTemplate.update("INSERT IGNORE INTO sys_company_brand (id, code, label_zh, label_en, sort_order, status) "
                    + "VALUES (1, 'TB', '閃蜂', 'FlashBee', 1, 1)");
            jdbcTemplate.update("INSERT IGNORE INTO sys_company_brand (id, code, label_zh, label_en, sort_order, status) "
                    + "VALUES (2, 'MF', 'mFood', 'mFood', 2, 1)");
        } catch (Exception e) {
            log.warn("公司品牌种子数据插入失败（可忽略）: {}", e.getMessage());
        }
        log.info("公司品牌配置表 sys_company_brand 就绪");
    }

    /**
     * 150 脚本等效：领用管理——签名、归还及事件闭环表自动创建（幂等）
     */
    private void migrateEamClaimTables() {
        // 1. 领用登记主表
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_claim ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "claim_no VARCHAR(32) NOT NULL COMMENT '领用编号', "
                        + "asset_id BIGINT NOT NULL COMMENT '资产 ID', "
                        + "employee_id BIGINT NOT NULL COMMENT '领用人 ID', "
                        + "operator_id BIGINT NULL COMMENT '操作人 ID', "
                        + "operator_name VARCHAR(64) NOT NULL COMMENT '操作人姓名快照', "
                        + "status VARCHAR(20) NOT NULL DEFAULT 'pending_signature' COMMENT '状态', "
                        + "signature_status VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT '签署状态', "
                        + "claim_date DATE NOT NULL COMMENT '领用日期', "
                        + "claim_reason VARCHAR(500) NULL COMMENT '领用用途', "
                        + "remark VARCHAR(500) NULL COMMENT '备注', "
                        + "proxy_mode TINYINT NOT NULL DEFAULT 0 COMMENT '0=本人 1=代办', "
                        + "proxy_reason VARCHAR(500) NULL COMMENT '代办原因', "
                        + "signed_at DATETIME NULL COMMENT '签署时间', "
                        + "signature_evidence_id BIGINT NULL COMMENT '签名凭证 ID', "
                        + "return_date DATE NULL COMMENT '归还日期', "
                        + "return_reason VARCHAR(500) NULL COMMENT '归还原因', "
                        + "return_id BIGINT NULL COMMENT '关联归还记录 ID', "
                        + "cancelled_reason VARCHAR(500) NULL COMMENT '取消原因', "
                        + "content_hash VARCHAR(64) NULL COMMENT '内容 SHA-256', "
                        + "created_by VARCHAR(64) NULL COMMENT '创建人', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "UNIQUE KEY uk_claim_no (claim_no), "
                        + "INDEX idx_asset (asset_id), INDEX idx_employee (employee_id), "
                        + "INDEX idx_status (status), INDEX idx_signature (signature_status)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='资产领用登记表'");

        // 2. 领用凭证
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_claim_evidence ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "claim_id BIGINT NOT NULL COMMENT '关联领用 ID', "
                        + "evidence_type VARCHAR(20) NOT NULL DEFAULT 'signature' COMMENT '凭证类型', "
                        + "file_name VARCHAR(255) NULL COMMENT '原始文件名', "
                        + "storage_path MEDIUMTEXT NOT NULL COMMENT '存储路径或 Data URL', "
                        + "content_type VARCHAR(64) NULL COMMENT 'MIME 类型', "
                        + "file_size INT NULL COMMENT '文件大小', "
                        + "content_hash VARCHAR(64) NULL COMMENT '文件 SHA-256', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "INDEX idx_claim (claim_id)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='领用/归还凭证附件表'");

        // 3. 归还记录
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_return ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "return_no VARCHAR(32) NOT NULL COMMENT '归还编号', "
                        + "claim_id BIGINT NOT NULL COMMENT '关联领用 ID', "
                        + "asset_id BIGINT NOT NULL COMMENT '资产 ID', "
                        + "employee_id BIGINT NOT NULL COMMENT '归还人 ID', "
                        + "operator_name VARCHAR(64) NOT NULL COMMENT '操作人姓名', "
                        + "return_date DATE NOT NULL COMMENT '归还日期', "
                        + "return_reason VARCHAR(500) NULL COMMENT '归还原因', "
                        + "condition_note VARCHAR(500) NULL COMMENT '资产状况说明', "
                        + "return_evidence_id BIGINT NULL COMMENT '归还凭证 ID', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_by VARCHAR(64) NULL, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "UNIQUE KEY uk_return_no (return_no), "
                        + "INDEX idx_claim (claim_id), INDEX idx_asset (asset_id)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='资产归还记录表'");

        // 4. 领用事件流水
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_claim_event ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "claim_id BIGINT NOT NULL COMMENT '关联领用 ID', "
                        + "event_type VARCHAR(30) NOT NULL COMMENT '事件类型', "
                        + "operator_name VARCHAR(64) NOT NULL COMMENT '操作人', "
                        + "remark VARCHAR(500) NULL COMMENT '事件备注', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "INDEX idx_claim (claim_id)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='领用操作事件流水表'");

        // 5. biz_eam_asset 补列
        addColumnIfAbsent("biz_eam_asset", "current_holder_id",
                "ALTER TABLE biz_eam_asset ADD COLUMN current_holder_id BIGINT NULL "
                        + "COMMENT '当前持有人 ID' AFTER company_brand");
        addColumnIfAbsent("biz_eam_asset", "active_claim_id",
                "ALTER TABLE biz_eam_asset ADD COLUMN active_claim_id BIGINT NULL "
                        + "COMMENT '当前活跃领用 ID' AFTER current_holder_id");

        log.info("领用管理表 biz_eam_claim / biz_eam_claim_evidence / biz_eam_return / biz_eam_claim_event 就绪");
    }

    /**
     * 154 脚本等效：资产标签模板 + 资产-标签绑定关系表自动创建（幂等）
     */
    private void migrateEamAssetTagTables() {
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_asset_tag ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "name VARCHAR(100) NOT NULL COMMENT '标签名称', "
                        + "description VARCHAR(500) DEFAULT '' COMMENT '标签描述', "
                        + "bg_color VARCHAR(16) NOT NULL DEFAULT '#1890FF' COMMENT '标签背景色', "
                        + "text_color VARCHAR(16) NOT NULL DEFAULT '#FFFFFF' COMMENT '标签文字颜色', "
                        + "display_fields VARCHAR(500) NOT NULL DEFAULT '' COMMENT '展示字段配置（逗号分隔的资产字段 key 列表）', "
                        + "status VARCHAR(16) NOT NULL DEFAULT 'enabled' COMMENT '状态：enabled/disabled', "
                        + "sort INT NOT NULL DEFAULT 0 COMMENT '排序（升序）', "
                        + "updated_by VARCHAR(64) DEFAULT '' COMMENT '最后更新人', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "KEY idx_tag_status (status), "
                        + "KEY idx_tag_sort (sort)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='资产标签模板'");

        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_eam_asset_tag_binding ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "asset_id BIGINT NOT NULL COMMENT '关联资产ID', "
                        + "tag_id BIGINT NOT NULL COMMENT '关联标签模板ID', "
                        + "is_primary TINYINT NOT NULL DEFAULT 0 COMMENT '是否主标签：1=是，0=否', "
                        + "created_by VARCHAR(64) DEFAULT '' COMMENT '创建人', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "UNIQUE KEY uk_asset_tag (asset_id, tag_id), "
                        + "KEY idx_binding_asset (asset_id), "
                        + "KEY idx_binding_tag (tag_id)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='资产-标签绑定关系'");
        log.info("资产标签表 biz_eam_asset_tag + biz_eam_asset_tag_binding 就绪");
        // 种子数据已移除，用户需手动创建标签模板
    }

    /**
     * 148 脚本等效：资产编号规则重构——补 company_brand 列 + 分类编码迁移（旧长码→每级2位全路径码）
     * 旧码: 10001/10001001 → 新码: 01/0101
     */
    private void migrateAssetCodeRule() {
        // 1. 补 company_brand 列
        addColumnIfAbsent("biz_eam_asset", "company_brand",
                "ALTER TABLE biz_eam_asset ADD COLUMN company_brand TINYINT DEFAULT NULL "
                        + "COMMENT '所属品牌：1=闪蜂(TB), 2=mFood(MF)' AFTER batch_id");

        // 2. 分类编码迁移（仅当旧码仍存在时执行，幂等）
        //    旧 L1: 10001→01, 10002→02, 10003→03, 10004→04
        //    旧 L2: 10001001→0101, ..., 10003002→0302
        String[][] catMappings = {
                {"10004", "04"}, {"10003", "03"}, {"10002", "02"}, {"10001", "01"},
                {"10001004", "0104"}, {"10001003", "0103"}, {"10001002", "0102"}, {"10001001", "0101"},
                {"10002002", "0202"}, {"10002001", "0201"},
                {"10003002", "0302"}, {"10003001", "0301"},
        };
        String[] refTables = {"biz_eam_brand", "biz_eam_model", "biz_eam_asset"};
        String refColumn = "category_code";

        for (String[] mapping : catMappings) {
            String oldCode = mapping[0];
            String newCode = mapping[1];
            // 更新分类表
            try {
                int updated = jdbcTemplate.update(
                        "UPDATE biz_eam_category SET code = ? WHERE code = ? AND deleted = 0", newCode, oldCode);
                if (updated > 0) {
                    log.info("分类编码迁移: {} → {} ({}条)", oldCode, newCode, updated);
                }
            } catch (Exception e) {
                log.warn("分类编码迁移失败 ({}→{}): {}", oldCode, newCode, e.getMessage());
            }
            // 级联更新引用表
            for (String table : refTables) {
                try {
                    jdbcTemplate.update("UPDATE " + table + " SET " + refColumn + " = ? WHERE " + refColumn + " = ?",
                            newCode, oldCode);
                } catch (Exception e) {
                    // 表可能不存在或无数据，忽略
                    log.debug("级联更新 {}.{} 失败 ({}→{}): {}", table, refColumn, oldCode, newCode, e.getMessage());
                }
            }
        }
        log.info("资产编号规则重构: company_brand 列就绪 + 分类编码迁移完成");
    }

    /**
     * 分类编码去横杠迁移：将中间格式 01-01/01-01-01 转为最终格式 0101/010101
     * 仅处理包含横杠的编码，幂等安全
     */
    private void migrateCategoryCodeDashRemoval() {
        String[] refTables = {"biz_eam_category", "biz_eam_brand", "biz_eam_model", "biz_eam_asset"};
        String refColumn = "category_code";
        String codeColumn = "code";

        // 查询所有含横杠的分类编码
        try {
            List<String> dashCodes = jdbcTemplate.queryForList(
                    "SELECT DISTINCT code FROM biz_eam_category WHERE code LIKE '%-%' AND deleted = 0", String.class);
            for (String oldCode : dashCodes) {
                String newCode = oldCode.replace("-", "");
                // 更新分类表
                try {
                    int updated = jdbcTemplate.update(
                            "UPDATE biz_eam_category SET code = ? WHERE code = ? AND deleted = 0", newCode, oldCode);
                    if (updated > 0) {
                        log.info("分类编码去横杠: {} → {} ({}条)", oldCode, newCode, updated);
                    }
                } catch (Exception e) {
                    log.warn("分类表编码去横杠失败 ({}→{}): {}", oldCode, newCode, e.getMessage());
                }
                // 级联更新引用表
                for (String table : refTables) {
                    if ("biz_eam_category".equals(table)) continue; // 已处理
                    try {
                        int updated = jdbcTemplate.update(
                                "UPDATE " + table + " SET " + refColumn + " = ? WHERE " + refColumn + " = ?",
                                newCode, oldCode);
                        if (updated > 0) {
                            log.info("级联更新 {}.{}: {} → {} ({}条)", table, refColumn, oldCode, newCode, updated);
                        }
                    } catch (Exception e) {
                        log.debug("级联更新 {}.{} 失败 ({}→{}): {}", table, refColumn, oldCode, newCode, e.getMessage());
                    }
                }
            }
        } catch (Exception e) {
            log.warn("分类编码去横杠迁移失败: {}", e.getMessage());
        }
        log.info("分类编码去横杠迁移完成");
    }

    /** EAM 验收入库批次明细增加照片字段 (126 脚本等效) */
    private void migrateEamInboundPhotos() {
        // 仅当表已存在时才补列，避免首次启动表尚未创建时报错
        Integer tableCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'biz_eam_inbound_batch_item'",
                Integer.class);
        if (tableCount != null && tableCount > 0) {
            addColumnIfAbsent("biz_eam_inbound_batch_item", "photos",
                    "ALTER TABLE biz_eam_inbound_batch_item ADD COLUMN photos JSON DEFAULT NULL "
                            + "COMMENT '验收照片JSON数组 [{name,dataUrl}]' AFTER reject_reason");
        }
    }

    /**
     * 为所有缺少职务记录的员工补一条默认「入职」记录:
     * - 生效日期 = 员工账号创建日期
     * - 服务部门 = 员工当前部门名称
     * - 职位 = 员工当前职位名称
     * - 职级序列/职级/职等 = 员工当前快照
     * - 工作国家 = 中国
     * - 其余字段为空
     */
    private void backfillInitialPositionRecords() {
        // 查询所有未删除的员工（排除内置系统账号：它不是员工，不应拿到职务/入职记录）
        List<Map<String, Object>> users = jdbcTemplate.queryForList(
                "SELECT id, department, position, position_en, sequence, job_level, `rank`, created_at "
                        + "FROM sys_user WHERE deleted = 0 AND username <> ?",
                BuiltinAccounts.ADMIN_USERNAME);
        if (users.isEmpty()) return;

        // 查询已有职务记录的 user_id 集合
        List<Long> usersWithRecords = jdbcTemplate.queryForList(
                "SELECT DISTINCT user_id FROM emp_position_record WHERE deleted = 0",
                Long.class);
        java.util.Set<Long> hasRecord = new java.util.HashSet<>(usersWithRecords);

        int count = 0;
        for (Map<String, Object> user : users) {
            Long userId = ((Number) user.get("id")).longValue();
            if (hasRecord.contains(userId)) continue;

            // 生效日期取账号创建日期，格式 yyyy-MM-dd
            String effectiveDate = "1970-01-01";
            Object createdAt = user.get("created_at");
            if (createdAt != null) {
                String dateStr = createdAt.toString();
                // 兼容 java.sql.Timestamp / LocalDateTime / 字符串
                effectiveDate = dateStr.length() >= 10 ? dateStr.substring(0, 10) : dateStr;
            }

            String serviceDept = user.get("department") != null ? user.get("department").toString() : null;
            String positionName = user.get("position") != null ? user.get("position").toString() : null;
            String sequenceType = user.get("sequence") != null ? user.get("sequence").toString() : null;
            String positionLevel = user.get("job_level") != null ? user.get("job_level").toString() : null;
            String rankCode = user.get("rank") != null ? user.get("rank").toString() : null;

            jdbcTemplate.update(
                    "INSERT INTO emp_position_record "
                            + "(user_id, effective_date, effective_seq, operation, "
                            + "service_dept, sequence_type, position_level, rank_code, "
                            + "work_country, deleted, created_at, updated_at) "
                            + "VALUES (?, ?, 0, '入职', ?, ?, ?, ?, '中国', 0, NOW(), NOW())",
                    userId, effectiveDate,
                    serviceDept, sequenceType, positionLevel, rankCode);
            // 刻意不写 operation_code：本方法在 @Order(5) 执行，早于 hr:effective-engine:v1.0（@Order(31)）
            // 的加列与回填，先写会让首次启动报 Unknown column；插入后由该迁移回填成 ONBOARD。
            count++;
        }
        if (count > 0) {
            log.info("已为 {} 名员工补录默认「入职」职务记录", count);
        } else {
            log.info("所有员工已有职务记录，无需补录");
        }
    }

    /** avatar 字段扩容: VARCHAR(255) → MEDIUMTEXT, 支持 base64 Data URL / DiceBear URL 等长文本存储 (与 73_avatar_mediumtext.sql 等效) */
    private void migrateAvatarMediumText() {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_user' AND COLUMN_NAME = 'avatar'",
                Integer.class);
        if (count == null || count == 0) {
            return;
        }
        String type = jdbcTemplate.queryForObject(
                "SELECT DATA_TYPE FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_user' AND COLUMN_NAME = 'avatar'",
                String.class);
        if (!"mediumtext".equalsIgnoreCase(type)) {
            jdbcTemplate.execute(
                    "ALTER TABLE sys_user MODIFY COLUMN avatar MEDIUMTEXT COMMENT '头像（pikachu expression / dicebear URL / base64）'");
            log.info("已将 sys_user.avatar 扩容为 MEDIUMTEXT");
        }
    }

    /** quick_favorites 字段扩容: VARCHAR(1024) → TEXT, 防止收藏较多时 JSON 截断 */
    private void migrateQuickFavoritesToText() {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_user' AND COLUMN_NAME = 'quick_favorites'",
                Integer.class);
        if (count == null || count == 0) {
            return;
        }
        String type = jdbcTemplate.queryForObject(
                "SELECT DATA_TYPE FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_user' AND COLUMN_NAME = 'quick_favorites'",
                String.class);
        if (!"text".equalsIgnoreCase(type)) {
            jdbcTemplate.execute(
                    "ALTER TABLE sys_user MODIFY COLUMN quick_favorites TEXT COMMENT '快捷入口菜单key列表，JSON数组格式'");
            log.info("已将 sys_user.quick_favorites 扩容为 TEXT");
        }
    }

    /**
     * AI 中心表自动创建 (85_ai_center_tables / 88_dept_auth_group / 68_llm_usage 脚本等效)
     * 包含 ai_provider, ai_model(含 86/92 增量列), ai_employee_auth, ai_quota_config,
     * ai_dept_auth_group, ai_dept_auth_group_dept, ai_dept_auth_group_model,
     * biz_llm_usage 共 8 张表。全部使用 CREATE TABLE IF NOT EXISTS，幂等安全。
     * 注：一代 ai_position_model_mapping / ai_role_model_mapping / ai_department_auth /
     * ai_usage_log / ai_tool_registry 已随授权源收敛到二代（ai_dept_auth_group* /
     * ai_emp_pos_auth_strategy / ai_emp_role_auth）与 biz_llm_usage 计量而退役，不再建表。
     */
    private void migrateAiCenterTables() {
        // 1. ai_provider
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS ai_provider ("
            + "id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,"
            + "provider_key VARCHAR(50) NOT NULL UNIQUE COMMENT '供应商标识',"
            + "name VARCHAR(100) NOT NULL COMMENT '供应商名称',"
            + "description VARCHAR(500) DEFAULT NULL COMMENT '供应商描述',"
            + "api_base_url VARCHAR(500) DEFAULT NULL COMMENT 'API 基础 URL',"
            + "api_key VARCHAR(500) DEFAULT NULL COMMENT 'API Key(加密存储)',"
            + "status TINYINT DEFAULT 1 COMMENT '状态：1=启用 0=停用',"
            + "is_default TINYINT DEFAULT 0 COMMENT '是否默认供应商',"
            + "config_json TEXT DEFAULT NULL COMMENT '配置信息 JSON',"
            + "sort_order INT DEFAULT 0 COMMENT '排序',"
            + "deleted TINYINT DEFAULT 0 COMMENT '逻辑删除',"
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP,"
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,"
            + "INDEX idx_provider_key (provider_key), INDEX idx_status (status)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI 供应商表'");

        // 2. ai_model (含 86 能力字段 + 92 deploy_type, 唯一约束用 87 新版)
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS ai_model ("
            + "id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,"
            + "provider_id BIGINT DEFAULT NULL COMMENT '供应商 ID',"
            + "model_key VARCHAR(50) NOT NULL COMMENT '模型标识',"
            + "name VARCHAR(100) NOT NULL COMMENT '模型名称',"
            + "version VARCHAR(64) DEFAULT NULL COMMENT '模型版本号',"
            + "description VARCHAR(500) DEFAULT NULL COMMENT '模型描述',"
            + "api_compat VARCHAR(20) DEFAULT 'openai' COMMENT 'API 兼容格式',"
            + "modalities VARCHAR(100) DEFAULT 'text' COMMENT '支持模态',"
            + "vision_support TINYINT DEFAULT 0 COMMENT '视觉理解',"
            + "function_calling TINYINT DEFAULT 0 COMMENT '工具调用',"
            + "json_mode TINYINT DEFAULT 0 COMMENT 'JSON 模式',"
            + "streaming TINYINT DEFAULT 1 COMMENT '流式响应',"
            + "thinking_mode TINYINT DEFAULT 0 COMMENT '思考模式',"
            + "type VARCHAR(50) DEFAULT 'chat' COMMENT '模型类型',"
            + "deploy_type VARCHAR(20) NOT NULL DEFAULT 'cloud' COMMENT '部署类型',"
            + "context_window INT DEFAULT 0 COMMENT '上下文窗口',"
            + "max_output_tokens INT DEFAULT 0 COMMENT '最大输出 tokens',"
            + "input_price DECIMAL(10,6) DEFAULT 0 COMMENT '输入价格',"
            + "output_price DECIMAL(10,6) DEFAULT 0 COMMENT '输出价格',"
            + "cached_input_price DECIMAL(10,4) DEFAULT NULL COMMENT '缓存命中输入价',"
            + "currency VARCHAR(10) DEFAULT 'CNY' COMMENT '计费币种',"
            + "concurrency_limit INT DEFAULT NULL COMMENT '并发限制',"
            + "status TINYINT DEFAULT 1 COMMENT '状态',"
            + "sort_order INT DEFAULT 0 COMMENT '排序',"
            + "updated_by VARCHAR(50) DEFAULT NULL COMMENT '最后更新人',"
            + "deleted TINYINT DEFAULT 0 COMMENT '逻辑删除',"
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP,"
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,"
            + "UNIQUE KEY uk_provider_key_version (provider_id, model_key, version),"
            + "INDEX idx_provider_id (provider_id), INDEX idx_status (status)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI 模型表'");

        // 3. ai_employee_auth
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS ai_employee_auth ("
            + "id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,"
            + "employee_id BIGINT NOT NULL, model_id BIGINT NOT NULL,"
            + "has_permission TINYINT DEFAULT 1, limit_type VARCHAR(20) DEFAULT 'none',"
            + "daily_limit INT DEFAULT 0, monthly_limit INT DEFAULT 0, custom_limit INT DEFAULT 0,"
            + "current_daily_usage BIGINT DEFAULT 0, current_monthly_usage BIGINT DEFAULT 0,"
            + "reset_date DATE DEFAULT NULL,"
            + "status TINYINT DEFAULT 1, deleted TINYINT DEFAULT 0,"
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP,"
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,"
            + "UNIQUE KEY uk_employee_model (employee_id, model_id),"
            + "INDEX idx_employee_id (employee_id), INDEX idx_model_id (model_id)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='员工模型权限表'");

        // 4. ai_quota_config
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS ai_quota_config ("
            + "id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,"
            + "quota_type VARCHAR(20) NOT NULL, target_id BIGINT NOT NULL,"
            + "model_id BIGINT DEFAULT NULL,"
            + "daily_quota INT DEFAULT 0, monthly_quota INT DEFAULT 0,"
            + "used_today BIGINT DEFAULT 0, used_month BIGINT DEFAULT 0,"
            + "quota_period_start DATE DEFAULT NULL, quota_period_end DATE DEFAULT NULL,"
            + "auto_reset TINYINT DEFAULT 1, reset_day_of_month TINYINT DEFAULT 1,"
            + "status TINYINT DEFAULT 1, deleted TINYINT DEFAULT 0,"
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP,"
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,"
            + "UNIQUE KEY uk_quota_target_model (quota_type, target_id, model_id),"
            + "INDEX idx_quota_type_id (quota_type, target_id), INDEX idx_model_id (model_id)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='部门/员工额度配置表'");

        // 5. ai_dept_auth_group (88_dept_auth_group)
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS ai_dept_auth_group ("
            + "id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,"
            + "config_code VARCHAR(32) DEFAULT NULL COMMENT '配置ID（按编号生成规则 ai_dept_model_auth 生成）',"
            + "name VARCHAR(100) NOT NULL, description VARCHAR(500) DEFAULT NULL,"
            + "data_residency TINYINT DEFAULT 0,"
            + "status TINYINT DEFAULT 1, total_employee_count INT DEFAULT 0,"
            + "updated_by VARCHAR(50) DEFAULT NULL, deleted TINYINT DEFAULT 0,"
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP,"
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,"
            + "INDEX idx_status (status)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='部门模型授权策略主表'");

        // 6. ai_dept_auth_group_dept
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS ai_dept_auth_group_dept ("
            + "id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,"
            + "group_id BIGINT NOT NULL, department_id BIGINT NOT NULL,"
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP,"
            + "UNIQUE KEY uk_group_dept (group_id, department_id),"
            + "INDEX idx_group_id (group_id), INDEX idx_department_id (department_id)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='策略-部门关联表'");

        // 7. ai_dept_auth_group_model
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS ai_dept_auth_group_model ("
            + "id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,"
            + "group_id BIGINT NOT NULL, model_id BIGINT NOT NULL,"
            + "vision_support TINYINT DEFAULT 1, function_calling TINYINT DEFAULT 1,"
            + "json_mode TINYINT DEFAULT 1, streaming TINYINT DEFAULT 1,"
            + "thinking_mode TINYINT DEFAULT 1, priority INT DEFAULT 0,"
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP,"
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,"
            + "UNIQUE KEY uk_group_model (group_id, model_id),"
            + "INDEX idx_group_id (group_id), INDEX idx_model_id (model_id)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='策略-模型授权与能力配置表'");

        // 8. biz_llm_usage (68_llm_usage)
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS biz_llm_usage ("
            + "id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,"
            + "username VARCHAR(64) NOT NULL, mode VARCHAR(16) NOT NULL,"
            + "channel VARCHAR(16) NOT NULL, model VARCHAR(64) NOT NULL,"
            + "prompt_tokens INT NOT NULL DEFAULT 0, completion_tokens INT NOT NULL DEFAULT 0,"
            + "cached_tokens INT NOT NULL DEFAULT 0,"
            + "cost DECIMAL(12,6) NOT NULL DEFAULT 0, currency VARCHAR(8) NOT NULL DEFAULT '',"
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP,"
            + "INDEX idx_user_time (username, created_at), INDEX idx_time (created_at)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI 助手使用统计明细'");

        log.info("AI 中心表自动创建完成 (幂等, 已存在则跳过)");

        // ---- 种子数据: 供应商 + 模型 (INSERT IGNORE 幂等) ----
        jdbcTemplate.execute(
            "INSERT IGNORE INTO ai_provider (provider_key, name, description, api_base_url, status, is_default, sort_order) VALUES"
            + " ('dashscope', '阿里云百炼', '阿里云百炼大模型平台 (通义千问系列)', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 1, 1, 1),"
            + " ('deepseek', 'DeepSeek', 'DeepSeek 大模型', 'https://api.deepseek.com/v1', 1, 0, 2)");

        // 模型种子: 使用子查询获取 provider_id, 避免硬编码自增 ID
        // version 必须写非空值: 唯一键 uk_provider_key_version(provider_id, model_key, version) 在 MySQL 下不约束 NULL,
        // 写 NULL 会让下面的 INSERT IGNORE 每次启动都多插一份重复模型（存量 21 行/3 个模型即由此而来，
        // 由 ai:model-dedup:v1.0 清理）
        jdbcTemplate.execute(
            "INSERT IGNORE INTO ai_model (provider_id, model_key, name, version, description, api_compat, type, deploy_type,"
            + " modalities, vision_support, function_calling, json_mode, streaming, thinking_mode,"
            + " context_window, max_output_tokens, input_price, output_price, cached_input_price, currency,"
            + " status, sort_order)"
            + " SELECT p.id, 'qwen3.7-flash', '通义千问 3.7 Flash', 'default', '阿里云百炼 qwen3.7-flash 轻量模型',"
            + " 'openai', 'chat', 'cloud', 'text', 0, 1, 1, 1, 0,"
            + " 200000, 8192, 0.200000, 0.800000, 0.040000, 'CNY', 1, 1"
            + " FROM ai_provider p WHERE p.provider_key = 'dashscope' LIMIT 1");

        jdbcTemplate.execute(
            "INSERT IGNORE INTO ai_model (provider_id, model_key, name, version, description, api_compat, type, deploy_type,"
            + " modalities, vision_support, function_calling, json_mode, streaming, thinking_mode,"
            + " context_window, max_output_tokens, input_price, output_price, cached_input_price, currency,"
            + " status, sort_order)"
            + " SELECT p.id, 'deepseek-chat', 'DeepSeek Chat', 'default', 'DeepSeek-V3 对话模型',"
            + " 'openai', 'chat', 'cloud', 'text', 0, 1, 1, 1, 1,"
            + " 128000, 8192, 0.220000, 0.660000, NULL, 'USD', 1, 2"
            + " FROM ai_provider p WHERE p.provider_key = 'deepseek' LIMIT 1");

        jdbcTemplate.execute(
            "INSERT IGNORE INTO ai_model (provider_id, model_key, name, version, description, api_compat, type, deploy_type,"
            + " modalities, vision_support, function_calling, json_mode, streaming, thinking_mode,"
            + " context_window, max_output_tokens, input_price, output_price, cached_input_price, currency,"
            + " status, sort_order)"
            + " SELECT p.id, 'deepseek-v4-flash', 'DeepSeek V4 Flash', 'default', 'DeepSeek V4 Flash 轻量模型',"
            + " 'openai', 'chat', 'cloud', 'text', 0, 1, 1, 1, 0,"
            + " 128000, 8192, 0.220000, 0.660000, NULL, 'USD', 1, 3"
            + " FROM ai_provider p WHERE p.provider_key = 'deepseek' LIMIT 1");

        log.info("AI 供应商与模型种子数据插入完成 (幂等)");

        // 清理开发环境占位符 API Key（sk-test_* 等测试密钥不应被视为真实对接）
        int cleaned = jdbcTemplate.update(
            "UPDATE ai_provider SET api_key = NULL WHERE api_key LIKE 'sk-test_%' OR api_key LIKE '%placeholder%' OR api_key LIKE '%test_%key%'");
        if (cleaned > 0) {
            log.info("已清理 {} 个供应商的占位符 API Key", cleaned);
        }
    }

    /** 消费风控登记制: biz_fin_risk_config 新增 status 列 (表存在时才迁移, 与 66_fin_risk_config_status.sql 等效) */
    private void migrateFinRiskStatusColumn() {
        Integer tables = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'biz_fin_risk_config'",
                Integer.class);
        if (tables == null || tables == 0) {
            return;
        }
        addColumnIfAbsent("biz_fin_risk_config", "status",
                "ALTER TABLE biz_fin_risk_config ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'enabled' "
                        + "COMMENT '状态: enabled=启用 disabled=停用' AFTER risk_mode");
    }

    /** 消费风控已付池增强: 未付部分释放方式 release_mode + 每月释放比例 monthly_release_ratio (与 67 脚本等效) */
    private void migrateFinRiskReleaseColumns() {
        Integer tables = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'biz_fin_risk_config'",
                Integer.class);
        if (tables == null || tables == 0) {
            return;
        }
        addColumnIfAbsent("biz_fin_risk_config", "release_mode",
                "ALTER TABLE biz_fin_risk_config ADD COLUMN release_mode VARCHAR(16) NOT NULL DEFAULT 'repay' "
                        + "COMMENT '未付部分释放方式: repay=还款释放 monthly=每月比例释放' AFTER status");
        addColumnIfAbsent("biz_fin_risk_config", "monthly_release_ratio",
                "ALTER TABLE biz_fin_risk_config ADD COLUMN monthly_release_ratio DECIMAL(6,4) NULL "
                        + "COMMENT '每月释放比例(小数, 如0.1000=10%/月, monthly模式生效)' AFTER release_mode");
    }

    /** 风控模型简化: 废弃 risk_mode / fixed_limit_amount / monthly_release_amount 列 (与 68 脚本等效) */
    private void migrateFinRiskSimplifyColumns() {
        Integer tables = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'biz_fin_risk_config'",
                Integer.class);
        if (tables == null || tables == 0) {
            return;
        }
        dropColumnIfPresent("biz_fin_risk_config", "risk_mode");
        dropColumnIfPresent("biz_fin_risk_config", "fixed_limit_amount");
        dropColumnIfPresent("biz_fin_risk_config", "monthly_release_amount");
    }

    /** 列存在时删除 */
    private void dropColumnIfPresent(String table, String column) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
                Integer.class, table, column);
        if (count != null && count > 0) {
            jdbcTemplate.execute("ALTER TABLE " + table + " DROP COLUMN " + column);
            log.info("已自动废弃字段 {}.{}", table, column);
        }
    }

    /** 回填存量员工的职级序列快照 (仅处理空值, 可重复执行) */
    private void backfillUserSequence() {
        int filled = jdbcTemplate.update(
                "UPDATE sys_user u JOIN sys_position p ON u.position_id = p.id "
                        + "SET u.sequence = p.sequence "
                        + "WHERE u.sequence IS NULL");
        if (filled > 0) {
            log.info("已回填 {} 名员工的职级序列快照", filled);
        }
    }

    /** 回填存量员工的职位英文名称快照 (仅处理空值, 可重复执行) */
    private void backfillUserPositionEn() {
        int filled = jdbcTemplate.update(
                "UPDATE sys_user u JOIN sys_position p ON u.position_id = p.id "
                        + "SET u.position_en = p.name_en "
                        + "WHERE u.position_en IS NULL AND p.name_en IS NOT NULL");
        if (filled > 0) {
            log.info("已回填 {} 名员工的职位英文名称快照", filled);
        }
    }

    /** 集团人事-职位表不存在时自动创建 */
    private void createPositionTableIfAbsent() {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_position'",
                Integer.class);
        if (count != null && count > 0) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE sys_position ("
                        + "id BIGINT PRIMARY KEY AUTO_INCREMENT, "
                        + "code VARCHAR(32) NULL COMMENT '职位ID（按编号生成规则 position_id 生成）', "
                        + "name VARCHAR(128) NOT NULL COMMENT '职位名称', "
                        + "name_en VARCHAR(128) NULL COMMENT '职位英文名称', "
                        + "sequence VARCHAR(8) NOT NULL COMMENT '职级序列: M=管理 T=技术 P=专业', "
                        + "job_level VARCHAR(32) NOT NULL COMMENT '职级', "
                        + "`rank` VARCHAR(8) NULL COMMENT '职等 R1~R5', "
                        + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', "
                        + "deleted INT DEFAULT 0 COMMENT '逻辑删除', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"
                        + ") COMMENT='集团人事-职位表'");
        log.info("已自动创建职位表 sys_position");
    }

    /** 组织架构-部门表不存在时自动创建 */
    private void createDepartmentTableIfAbsent() {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_department'",
                Integer.class);
        if (count != null && count > 0) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE sys_department ("
                        + "id BIGINT PRIMARY KEY AUTO_INCREMENT, "
                        + "code VARCHAR(64) NOT NULL COMMENT '部门编码', "
                        + "name VARCHAR(128) NOT NULL COMMENT '部门名称', "
                        + "parent_id BIGINT NULL COMMENT '上级部门ID', "
                        + "leader VARCHAR(64) NULL COMMENT '部门对接人', "
                        + "permissions TEXT NULL COMMENT '部门授权菜单权限 JSON数组', "
                        + "status INT DEFAULT 1 COMMENT '状态: 1=有效 0=无效', "
                        + "sort INT DEFAULT 0 COMMENT '排序', "
                        + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', "
                        + "deleted INT DEFAULT 0 COMMENT '逻辑删除', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"
                        + ") COMMENT='集团组织架构-部门表'");
        log.info("已自动创建部门表 sys_department");
    }

    private void addColumnIfAbsent(String table, String column, String alterSql) {
        // 空库时业务表可能由后续 initializer 创建；此时跳过，由该表的 DDL 自己带全列。
        // 已存在表仍按原逻辑补列，不改变存量库行为。
        Integer tables = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
                Integer.class, table);
        if (tables == null || tables == 0) return;
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
                Integer.class, table, column);
        if (count == null || count == 0) {
            jdbcTemplate.execute(alterSql);
            log.info("已自动迁移字段 {}.{}", table, column);
        }
    }

    /** 列是否已存在（供迁移后置校验使用，不吞异常：查不到就让本次迁移记为失败并重试） */
    private boolean columnExists(String table, String column) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
                Integer.class, table, column);
        return count != null && count > 0;
    }

    /**
     * 236: 企业门户「我的常用」持久化列。用 TEXT 而非 VARCHAR，
     * 收藏不设数量上限，系统总量只会越来越多，避免定长列静默截断出半个 JSON。
     */
    private void migratePortalFavoritesColumn() {
        addColumnIfAbsent("sys_user", "portal_favorites",
                "ALTER TABLE sys_user ADD COLUMN portal_favorites TEXT NULL "
                        + "COMMENT '企业门户常用系统编码列表，JSON 数组格式' AFTER quick_favorites");
    }

    /** 后置校验：列没真的建出来就不记成功版本，下次启动重试（防止误记导致生产缺列） */
    private void verifyPortalFavoritesColumn() {
        if (!columnExists("sys_user", "portal_favorites")) {
            throw new IllegalStateException("sys_user.portal_favorites 列未就绪");
        }
    }

    /**
     * 254: AI 助手偏好设置持久化列。用 TEXT 而非 VARCHAR，
     * 设置字段可能随产品迭代增加，不设长度上限避免截断。
     */
    private void migrateAiSettingsColumn() {
        addColumnIfAbsent("sys_user", "ai_settings",
                "ALTER TABLE sys_user ADD COLUMN ai_settings TEXT NULL "
                        + "COMMENT 'AI 助手偏好设置，JSON 格式' AFTER portal_favorites");
    }

    /** 后置校验：列没真的建出来就不记成功版本，下次启动重试 */
    private void verifyAiSettingsColumn() {
        if (!columnExists("sys_user", "ai_settings")) {
            throw new IllegalStateException("sys_user.ai_settings 列未就绪");
        }
    }

    /**
     * 255: 产研交付个人工作台布局持久化列。用 TEXT 而非 VARCHAR，
     * 布局 JSON 随区块增减可能变长，不设上限避免截断。
     */
    private void migrateWorkbenchLayoutColumn() {
        addColumnIfAbsent("sys_user", "workbench_layout",
                "ALTER TABLE sys_user ADD COLUMN workbench_layout TEXT NULL "
                        + "COMMENT '产研交付个人工作台布局偏好，JSON 格式' AFTER ai_settings");
    }

    /** 后置校验：列没真的建出来就不记成功版本，下次启动重试 */
    private void verifyWorkbenchLayoutColumn() {
        if (!columnExists("sys_user", "workbench_layout")) {
            throw new IllegalStateException("sys_user.workbench_layout 列未就绪");
        }
    }

    /**
     * 391: 商家端 APP 会话列。与 active_token 分列：后台系统与商家端 APP 可以同时在线，
     * 两端互不顶下线。长度与 active_token 一致（VARCHAR(512)），JWT 长度同源。
     */
    private void migrateAppTokenColumn() {
        addColumnIfAbsent("sys_user", "active_app_token",
                "ALTER TABLE sys_user ADD COLUMN active_app_token VARCHAR(512) NULL "
                        + "COMMENT '当前活跃的商家端APP令牌（平台员工登录商家端APP用，与active_token分列）' "
                        + "AFTER active_token");
    }

    /** 后置校验：列没真的建出来就不记成功版本，下次启动重试 */
    private void verifyAppTokenColumn() {
        if (!columnExists("sys_user", "active_app_token")) {
            throw new IllegalStateException("sys_user.active_app_token 列未就绪");
        }
    }

    /**
     * 246: sys_role 补 self_service_requestable 列（是否开放员工自助申请）。
     * <p>语义：1 = 该角色会出现在門戶「系統權限申請」页的参考角色目录里（仍需已持目标系统准入、
     * 启用中、非内置 admin）；0 = 不开放。它<b>不授予任何权限</b>，只决定角色在自助目录里是否可见；
     * 员工选中后也只是「建议」，最终由审批人在流程上指定授权角色。
     * <p>NOT NULL DEFAULT 0：存量角色一律不开放，避免加列瞬间把全量角色清单推到零权限员工面前。
     */
    private void migrateRoleSelfServiceColumn() {
        addColumnIfAbsent("sys_role", "self_service_requestable",
                "ALTER TABLE sys_role ADD COLUMN self_service_requestable TINYINT(1) NOT NULL DEFAULT 0 "
                        + "COMMENT '是否开放员工自助申请：1=出现在门户系统权限申请的参考角色目录，0=不开放' "
                        + "AFTER description");
    }

    /**
     * 378: sys_role 补 role_scope 列（角色作用域），并种子化 3 个集團側角色。
     * <p>语义：1=平台角色（角色管理/授权中心治理），2=商戶集團角色（商家中台·集團權限入口治理）。
     * 它不授予任何权限，只决定列表范围与哪个入口能写它；两类角色共用 sys_role_menu/sys_role_system 生效链路。
     * <p>不写 AFTER 子句：self_service_requestable 自身由前置迁移补列，依赖列位置会让新库建表顺序敏感。
     */
    private void migrateMerchantRoleScope() {
        addColumnIfAbsent("sys_role", "role_scope",
                "ALTER TABLE sys_role ADD COLUMN role_scope TINYINT NOT NULL DEFAULT 1 "
                        + "COMMENT '角色作用域：1=平台角色 2=商戶集團角色'");
        backfillMerchantMenuActions();
        seedMerchantGroupRoles();
    }

    /**
     * 回填商家中台菜单的 {@code sys_menu.actions}（可授动作集）。
     * <p>为何必须回填：新菜单建时 actions 为 NULL，授权中心列不出自定义动作，
     * 「跟進 / 標記已處理 / 終止 / 停用」这类能力只能给内置 admin（它直通），
     * 其他角色根本勾不到；同时 {@code MerchantRoleServiceImpl} 以本列作为动作合法性真值。
     * <p>只填 NULL/空值，不覆盖管理员在菜單配置里改过的动作集。
     */
    private void backfillMerchantMenuActions() {
        Map<String, String> actionsByMenu = new LinkedHashMap<>();
        actionsByMenu.put("merchant-role-list", "view,create,edit,disable");
        actionsByMenu.put("merchant-group-list", "view,create,edit,delete");
        actionsByMenu.put("store-info-list", "view,create,edit,export");
        actionsByMenu.put("contract-list", "view,create,export,terminate");
        actionsByMenu.put("brand-list", "view,create,edit,delete");
        actionsByMenu.put("merchant-settle-list", "view,copy,follow");
        actionsByMenu.put("merchant-unsettled-list", "view,edit,delete");
        actionsByMenu.put("merchant-feedback-list", "view,handle");
        int filled = 0;
        for (Map.Entry<String, String> entry : actionsByMenu.entrySet()) {
            List<String> actions = List.of(entry.getValue().split(","));
            filled += jdbcTemplate.update(
                    "UPDATE sys_menu SET actions = ? WHERE menu_key = ? AND deleted = 0 "
                            + "AND (actions IS NULL OR actions = '' OR actions = '[]')",
                    JsonUtils.toJson(actions), entry.getKey());
        }
        if (filled > 0) {
            log.info("已回填 {} 个商家中台菜单的可授动作集", filled);
        }
    }

    /**
     * 批次6 第二步 S1：商家侧可授系统面改为四个业务系统，并清理商家中台授权。
     * <p>清理范围严格限定：只动 {@code role_scope=2} 的角色，且只动 merchant 系统的菜单授权与准入；
     * 平台各模块初始化器给所有角色补的基线授权（rdm/meeting/cpm 等）一律不动——那些行重启就会被重新补上，
     * 删了也白删，而且它们不属于本次可授面。
     * <p>三个演示角色同时按新白名单重授：不重授的话，集团角色列表里会留着「无任何授权」的空角色，
     * 运营会以为授权功能坏了。
     */
    private void migrateMerchantGrantScopeV2() {
        int removedGrants = jdbcTemplate.update(
                "DELETE rm FROM sys_role_menu rm JOIN sys_menu m ON m.id = rm.menu_id "
                        + "JOIN sys_role r ON r.id = rm.role_id "
                        + "WHERE r.role_scope = 2 AND r.deleted = 0 AND m.system_code = 'merchant'");
        int removedAccess = jdbcTemplate.update(
                "DELETE rs FROM sys_role_system rs JOIN sys_role r ON r.id = rs.role_id "
                        + "WHERE r.role_scope = 2 AND r.deleted = 0 AND rs.system_code = 'merchant'");
        int reseeded = reseedMerchantRoleGrants();
        log.info("商家可授面收敛：清除 merchant 授权 {} 条 / 准入 {} 条，重授演示角色 {} 个",
                removedGrants, removedAccess, reseeded);
    }

    /**
     * 外賣到家 / 團購到店 / 超市百貨 三个系统的菜单恢复层级。
     * <p>2026-12-13 曾按「进入系统后不再套同名目录」扁平化，全部叶子升为顶级；现在按源系统自己的三段
     * （門店管理 / 商品管理 / 訂單中心）分组。目录 type=1、不带路径、不带动作集：
     * 侧栏只要目录有可见子菜单就显示，不需要单独授权；门户入口只认带路径的页面节点，目录不能占入口。
     * <p>叶子只改归属与排序：名称、图标、动作集、路径一律不动——动作集丢了，授权中心就勾不到自定义动作。
     */
    private void groupVerticalSystemMenus() {
        // {systemCode, 目录键, 名称, 英文名, 图标, 排序}
        String[][] dirs = {
                {"delivery", "delivery-store-mgmt", "門店管理", "Store Management", "HomeOutlined", "1"},
                {"delivery", "delivery-product-mgmt", "商品管理", "Product Management", "ShoppingOutlined", "2"},
                {"delivery", "delivery-order-center", "訂單中心", "Order Center", "CarryOutOutlined", "3"},
                {"groupbuy", "groupbuy-store-mgmt", "門店管理", "Store Management", "HomeOutlined", "1"},
                {"groupbuy", "groupbuy-product-mgmt", "商品管理", "Product Management", "ShoppingOutlined", "2"},
                {"groupbuy", "groupbuy-order-center", "訂單中心", "Order Center", "CarryOutOutlined", "3"},
                {"supermarket", "supermarket-store-mgmt", "門店管理", "Store Management", "HomeOutlined", "1"},
                {"supermarket", "supermarket-product-mgmt", "商品管理", "Product Management", "ShoppingOutlined", "2"},
                {"supermarket", "supermarket-order-center", "訂單中心", "Order Center", "CarryOutOutlined", "3"},
        };
        // {叶子键, 父级目录键, 组内排序}
        String[][] leaves = {
                {"delivery-store-list", "delivery-store-mgmt", "1"},
                {"delivery-store-category", "delivery-store-mgmt", "2"},
                {"delivery-product-list", "delivery-product-mgmt", "1"},
                {"delivery-product-category", "delivery-product-mgmt", "2"},
                {"delivery-product-tag", "delivery-product-mgmt", "3"},
                {"delivery-product-param", "delivery-product-mgmt", "4"},
                {"delivery-order-list", "delivery-order-center", "1"},
                {"delivery-refund-order", "delivery-order-center", "2"},
                {"delivery-refund-reason", "delivery-order-center", "3"},
                {"groupbuy-store-list", "groupbuy-store-mgmt", "1"},
                {"groupbuy-store-category", "groupbuy-store-mgmt", "2"},
                {"groupbuy-store-district", "groupbuy-store-mgmt", "3"},
                {"groupbuy-store-facility", "groupbuy-store-mgmt", "4"},
                {"groupbuy-product-list", "groupbuy-product-mgmt", "1"},
                {"groupbuy-product-category", "groupbuy-product-mgmt", "2"},
                {"groupbuy-points-template", "groupbuy-product-mgmt", "3"},
                {"groupbuy-product-tag", "groupbuy-product-mgmt", "4"},
                {"groupbuy-order-list", "groupbuy-order-center", "1"},
                {"groupbuy-verification", "groupbuy-order-center", "2"},
                {"groupbuy-appointment", "groupbuy-order-center", "3"},
                {"groupbuy-refund-reason", "groupbuy-order-center", "4"},
                {"groupbuy-review", "groupbuy-order-center", "5"},
                {"groupbuy-review-keyword", "groupbuy-order-center", "6"},
                {"supermarket-store-list", "supermarket-store-mgmt", "1"},
                {"supermarket-store-category", "supermarket-store-mgmt", "2"},
                {"supermarket-product-category", "supermarket-product-mgmt", "1"},
                {"supermarket-product-list", "supermarket-product-mgmt", "2"},
                {"supermarket-order-list", "supermarket-order-center", "1"},
                {"supermarket-refund-order", "supermarket-order-center", "2"},
        };
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        for (String[] dir : dirs) {
            Long menuId = queryMenuIdByKey(dir[1]);
            if (menuId == null) {
                jdbcTemplate.update("DELETE FROM sys_menu WHERE menu_key = ? AND deleted = 1", dir[1]);
                jdbcTemplate.update("INSERT INTO sys_menu (parent_id, menu_key, name, name_en, icon, type, sort_order, "
                                + "system_code, status, deleted, updated_by) "
                                + "VALUES (NULL, ?, ?, ?, ?, 1, ?, ?, 1, 0, 'system')",
                        dir[1], dir[2], dir[3], dir[4], Integer.parseInt(dir[5]), dir[0]);
            } else {
                jdbcTemplate.update("UPDATE sys_menu SET parent_id = NULL, name = ?, name_en = ?, icon = ?, type = 1, "
                                + "sort_order = ?, system_code = ?, updated_by = 'system' WHERE id = ?",
                        dir[2], dir[3], dir[4], Integer.parseInt(dir[5]), dir[0], menuId);
            }
            grantKeys.put(dir[1], new String[]{dir[2], null, dir[5]});
        }
        for (String[] leaf : leaves) {
            Long parentId = queryMenuIdByKey(leaf[1]);
            Long menuId = queryMenuIdByKey(leaf[0]);
            if (parentId == null || menuId == null) {
                throw new IllegalStateException("菜单层级重构：找不到 " + leaf[1] + " 或 " + leaf[0]);
            }
            jdbcTemplate.update("UPDATE sys_menu SET parent_id = ?, sort_order = ?, type = 2, updated_by = 'system' "
                    + "WHERE id = ?", parentId, Integer.parseInt(leaf[2]), menuId);
        }
        ensureAdminMenuGrants(grantKeys);
        permissionService.evictAll();
        log.info("外賣/團購/超市三个系统的菜单已按「門店管理 / 商品管理 / 訂單中心」分组");
    }

    /** 后置校验：9 个目录就绪、没有残留顶级页面、叶子都挂在同系统目录下、叶子动作集没被清掉 */
    private void verifyVerticalMenuHierarchy() {
        String inSystems = "'delivery','groupbuy','supermarket'";
        Integer dirs = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu WHERE deleted = 0 AND system_code IN (" + inSystems + ") "
                        + "AND type = 1 AND parent_id IS NULL", Integer.class);
        if (dirs == null || dirs != 9) {
            throw new IllegalStateException("三个系统的分组目录未就绪（应为 9 个，实为 " + dirs + "）");
        }
        Integer topPages = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu WHERE deleted = 0 AND system_code IN (" + inSystems + ") "
                        + "AND type = 2 AND parent_id IS NULL", Integer.class);
        if (topPages != null && topPages > 0) {
            throw new IllegalStateException("三个系统仍有 " + topPages + " 个顶级页面未归入目录");
        }
        Integer orphan = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu c LEFT JOIN sys_menu p ON p.id = c.parent_id AND p.deleted = 0 "
                        + "WHERE c.deleted = 0 AND c.system_code IN (" + inSystems + ") AND c.type = 2 "
                        + "AND (p.id IS NULL OR p.type <> 1 OR p.system_code <> c.system_code)", Integer.class);
        if (orphan != null && orphan > 0) {
            throw new IllegalStateException("三个系统有 " + orphan + " 个页面菜单没有挂在本系统目录下");
        }
        Integer emptyActions = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu WHERE deleted = 0 AND system_code IN (" + inSystems + ") "
                        + "AND type = 2 AND (actions IS NULL OR actions = '' OR actions = '[]')", Integer.class);
        if (emptyActions != null && emptyActions > 0) {
            throw new IllegalStateException("三个系统有 " + emptyActions + " 个页面菜单的动作集被清空，授权中心将勾不到自定义动作");
        }
    }

    /**
     * 商家中台菜单重构为「集團管理 / 門店管理 / 員工管理」三分组。
     * <p>重构前的三个问题：门店入口分裂在「商戶集團管理」与「門店管理」两处；「商戶集團管理」下 7 项里
     * 4 项与集团无关；「外賣到家」「團購到店」两个菜单名与业务系统同名，实际只是按业务类型筛门店。
     * <p>只改归属、名称、英文名、图标、类型与排序：{@code actions} 与 {@code path} 一律不动，
     * 避免把已有的动作集覆盖掉（动作集丢了，授权中心就勾不到自定义动作）。
     */
    private void restructureMerchantMenus() {
        // {menuKey, 名称, 英文名, 父级键或 null, 排序, 图标}
        String[][] shape = {
                {"merchant-group-root", "集團管理", "Group Management", null, "1", "ApartmentOutlined"},
                {"merchant-group-list", "集團列表", "Group List", "merchant-group-root", "1", "ClusterOutlined"},
                {"contract-list", "合同管理", "Contract Management", "merchant-group-root", "2", "FileTextOutlined"},
                {"brand-list", "品牌庫", "Brand Library", "merchant-group-root", "3", "TrademarkOutlined"},
                {"store-list", "門店管理", "Store Management", null, "2", "ShopOutlined"},
                {"store-info-list", "門店列表", "Store List", "store-list", "1", "DatabaseOutlined"},
                {"merchant-settle-list", "商家入駐", "Merchant Onboarding", "store-list", "2", "SolutionOutlined"},
                {"merchant-unsettled-list", "未入駐商家", "Not Onboarded", "store-list", "3", "ClockCircleOutlined"},
                {"merchant-feedback-list", "商家意見", "Merchant Feedback", "store-list", "4", "CommentOutlined"},
                {"merchant-staff-root", "員工管理", "Staff Management", null, "3", "TeamOutlined"},
                {"merchant-employee-account", "員工賬號管理", "Staff Accounts", "merchant-staff-root", "1", "UserOutlined"},
        };
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        for (String[] row : shape) {
            String menuKey = row[0];
            String parentKey = row[3];
            Long parentId = parentKey == null ? null : queryMenuIdByKey(parentKey);
            if (parentKey != null && parentId == null) {
                throw new IllegalStateException("商家中台菜单重构：父级不存在 " + parentKey);
            }
            int type = parentKey == null ? 1 : 2;
            int sort = Integer.parseInt(row[4]);
            Long menuId = queryMenuIdByKey(menuKey);
            if (menuId == null) {
                jdbcTemplate.update("DELETE FROM sys_menu WHERE menu_key = ? AND deleted = 1", menuKey);
                jdbcTemplate.update("INSERT INTO sys_menu (parent_id, menu_key, name, name_en, icon, type, sort_order, "
                                + "system_code, status, deleted, updated_by) "
                                + "VALUES (?, ?, ?, ?, ?, ?, ?, 'merchant', 1, 0, 'system')",
                        parentId, menuKey, row[1], row[2], row[5], type, sort);
            } else {
                jdbcTemplate.update("UPDATE sys_menu SET parent_id = ?, name = ?, name_en = ?, icon = ?, type = ?, "
                                + "sort_order = ?, system_code = 'merchant', updated_by = 'system' WHERE id = ?",
                        parentId, row[1], row[2], row[5], type, sort, menuId);
            }
            grantKeys.put(menuKey, new String[]{row[1], parentKey, row[4]});
        }
        ensureAdminMenuGrants(grantKeys);

        // 下线两个门店视图菜单：先清授权再软删，否则授权中心会留下指向已删菜单的幽灵勾选
        for (String retired : List.of("store-delivery", "store-groupbuy")) {
            Long menuId = queryMenuIdByKey(retired);
            if (menuId == null) {
                continue;
            }
            jdbcTemplate.update("DELETE FROM sys_role_menu WHERE menu_id = ?", menuId);
            jdbcTemplate.update("DELETE FROM sys_department_menu WHERE menu_id = ?", menuId);
            jdbcTemplate.update("UPDATE sys_menu SET deleted = 1, updated_by = 'system' WHERE id = ?", menuId);
        }
        permissionService.evictAll();
        log.info("商家中台菜单已重构为「集團管理 / 門店管理 / 員工管理」三分组");
    }

    /** 后置校验：三分组目录就绪、页面菜单都有父级、下线菜单与残留授权都不存在 */
    private void verifyMerchantMenuRestructure() {
        Integer dirs = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu WHERE deleted = 0 AND type = 1 AND parent_id IS NULL "
                        + "AND system_code = 'merchant' AND menu_key IN ('merchant-group-root','store-list','merchant-staff-root')",
                Integer.class);
        if (dirs == null || dirs != 3) {
            throw new IllegalStateException("商家中台三分组目录未就绪（应为 3 个顶级目录，实为 " + dirs + "）");
        }
        Integer orphan = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu c LEFT JOIN sys_menu p ON p.id = c.parent_id AND p.deleted = 0 "
                        + "WHERE c.deleted = 0 AND c.system_code = 'merchant' AND c.type = 2 "
                        + "AND (c.parent_id IS NULL OR p.id IS NULL)", Integer.class);
        if (orphan != null && orphan > 0) {
            throw new IllegalStateException("商家中台有 " + orphan + " 个页面菜单没有有效父级");
        }
        Integer retired = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu WHERE deleted = 0 AND menu_key IN ('store-delivery','store-groupbuy')",
                Integer.class);
        if (retired != null && retired > 0) {
            throw new IllegalStateException("已下线的门店视图菜单仍在：" + retired + " 个");
        }
        Integer ghost = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_role_menu rm JOIN sys_menu m ON m.id = rm.menu_id "
                        + "WHERE m.menu_key IN ('store-delivery','store-groupbuy')", Integer.class);
        if (ghost != null && ghost > 0) {
            throw new IllegalStateException("已下线菜单仍残留 " + ghost + " 条授权行");
        }
    }

    /**
     * 商家权限配置菜单（批次6 第二步 S2）。
     * <p>父级由页面降级为目录：它不再对应任何路由，能力拆给两个子菜单。
     * 拆分的实际意义是权限面：旧口径里「改角色名字」与「改角色能看哪些菜单」共用一个
     * merchant-role-list 锚点，只能改名字的运营顺手就能改权限面。
     * <p>「商家数据授权」本次不种：它的授权表与查询层过滤属 S4，先种菜单会留下
     * 「能配但不生效」的假功能（本仓铁律：菜单不得先于接口与页面）。
     */
    private void seedMerchantPermMenus() {
        Long parentId = queryMenuIdByKey("merchant-role-list");
        if (parentId == null) {
            throw new IllegalStateException("商家權限配置父菜單 merchant-role-list 不存在，无法挂子菜單");
        }
        jdbcTemplate.update("UPDATE sys_menu SET name = '商家權限配置', type = 1, actions = NULL, updated_by = 'system' "
                + "WHERE id = ?", parentId);
        // {menuKey, 名称, 父级, 排序, 图标, systemCode, 可授动作 CSV, 菜单类型}
        Object[][] menus = {
                {"merchant-auth-center", "商家授權中心", "merchant-role-list", "1", "UserSwitchOutlined", "iam", "view,edit", "2"},
                {"merchant-role-manage", "商家角色管理", "merchant-role-list", "2", "IdcardOutlined", "iam", "view,create,edit,disable,delete", "2"},
        };
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        seedVerticalMenus(menus, grantKeys, "商家權限配置子菜單");
    }

    /**
     * 后置校验：两个子菜单必须存在、挂在父下且为可进入的页面（type=2）。
     * <p>type 必须是 2：门户入口与侧栏可达性只认 type=2 且带路由的节点，误成目录会留下点不动的菜单。
     */
    private void verifyMerchantPermMenus() {
        Long bad = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu c JOIN sys_menu p ON c.parent_id = p.id "
                        + "WHERE p.menu_key = 'merchant-role-list' AND c.deleted = 0 AND c.type <> 2", Long.class);
        if (bad != null && bad > 0) {
            throw new IllegalStateException("商家權限配置下有 " + bad + " 个子菜单不是页面类型");
        }
        for (String key : List.of("merchant-auth-center", "merchant-role-manage")) {
            Long count = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM sys_menu WHERE menu_key = ? AND deleted = 0 AND type = 2", Long.class, key);
            if (count == null || count == 0) {
                throw new IllegalStateException("商家權限子菜单未就绪：" + key);
            }
        }
        Long parentStillPage = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu WHERE menu_key = 'merchant-role-list' AND deleted = 0 AND type <> 1",
                Long.class);
        if (parentStillPage != null && parentStillPage > 0) {
            throw new IllegalStateException("商家權限配置父级未降级为目录，会与子菜单路由重复");
        }
    }

    /**
     * 商家数据授权菜单（批次6 第二步 S4）。
     * <p>与「商家授權中心」「商家角色管理」并列，三者权限面分开：角色管理只管角色本身，
     * 授权中心管能进哪些系统/看哪些菜单，数据授权管能看哪些门店。
     * <p>actions 与前端 MENU_ACTIONS_MAP 逐字一致（view,create,edit,delete），否则授权中心勾不到。
     * <p>图标与兄弟菜单不重复（商家授權中心=UserSwitchOutlined、商家角色管理=IdcardOutlined）。
     */
    private void seedMerchantDataAuthMenu() {
        Long parentId = queryMenuIdByKey("merchant-role-list");
        if (parentId == null) {
            throw new IllegalStateException("商家權限配置父菜單 merchant-role-list 不存在，無法掛子菜單");
        }
        // {menuKey, 名称, 父级, 排序, 图标, systemCode, 可授动作 CSV, 菜单类型}
        Object[][] menus = {
                {"merchant-data-auth", "商家數據授權", "merchant-role-list", "3", "DeploymentUnitOutlined", "iam",
                        "view,create,edit,delete", "2"},
        };
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        seedVerticalMenus(menus, grantKeys, "商家數據授權");
    }

    /** 后置校验：菜单存在、为页面类型、挂在商家權限配置下、归属 iam 且动作集未被清空 */
    private void verifyMerchantDataAuthMenu() {
        Long count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu m JOIN sys_menu p ON m.parent_id = p.id "
                        + "WHERE m.menu_key = 'merchant-data-auth' AND m.deleted = 0 AND m.type = 2 "
                        + "AND m.system_code = 'iam' AND p.menu_key = 'merchant-role-list' "
                        + "AND m.actions IS NOT NULL AND m.actions <> '' AND m.actions <> '[]'",
                Long.class);
        if (count == null || count == 0) {
            throw new IllegalStateException("商家數據授權菜單 merchant-data-auth 未就緒");
        }
    }

    /**
     * 商家中台「員工賬號管理」独立菜单（S3a）。
     * <p>归入「員工管理」目录（用户确认的三分组结构）：员工账号跨集团，挂在集团或门店下都不准确。
     * <p>「凍結登錄」做成 disable 动作而非独立按钮权限点：冻结与停用是同一个状态的两种说法，
     * 拆两个动作会让授权中心出现两个含义重叠的勾选项。
     */
    private void seedMerchantEmployeeMenu() {
        // 父级「員工管理」目录由后面的菜单重构迁移（merchant:menu-restructure-v1）创建，而本迁移先于它登记：
        // 全新库按顺序首跑时父级还不存在，seedVerticalMenus 遇到父级缺失会整条跳过，菜单落不了库，
        // 后置校验随即抛异常并中断启动（生产实测循环重启）。这里先按重构迁移的同一份定义幂等补出目录，
        // 重构迁移随后会再校正一次，两条路径收敛到同一状态。
        ensureMerchantStaffRootMenu();
        // {menuKey, 名称, 父级, 排序, 图标, systemCode, 可授动作 CSV, 菜单类型}
        Object[][] menus = {
                {"merchant-employee-account", "員工賬號管理", "merchant-staff-root", "1", "UserOutlined", "merchant",
                        "view,create,edit,disable,delete", "2"},
        };
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        seedVerticalMenus(menus, grantKeys, "商家員工帳號");
    }

    /**
     * 幂等补出「員工管理」顶级目录。
     * <p>定义与 {@code merchant:menu-restructure-v1} 的 shape 表逐字一致（顶级、type=1、system_code=merchant、
     * 排序 3、图标 TeamOutlined、不带路径与动作集），已存在则不动。
     */
    private void ensureMerchantStaffRootMenu() {
        if (queryMenuIdByKey("merchant-staff-root") != null) {
            return;
        }
        jdbcTemplate.update("DELETE FROM sys_menu WHERE menu_key = 'merchant-staff-root' AND deleted = 1");
        jdbcTemplate.update("INSERT INTO sys_menu (parent_id, menu_key, name, name_en, icon, type, sort_order, "
                        + "system_code, status, deleted, updated_by) "
                        + "VALUES (NULL, 'merchant-staff-root', '員工管理', 'Staff Management', 'TeamOutlined', 1, 3, "
                        + "'merchant', 1, 0, 'system')");
        log.info("員工管理目錄不存在，已先補出（供員工賬號管理菜單掛載）");
    }

    /** 后置校验：菜单存在、是可进入的页面、且归属商家中台（归属错了商家账号会看不到或平台看不到） */
    private void verifyMerchantEmployeeMenu() {
        Integer bad = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu WHERE menu_key = 'merchant-employee-account' AND deleted = 0 "
                        + "AND type = 2 AND system_code = 'merchant'", Integer.class);
        if (bad == null || bad == 0) {
            throw new IllegalStateException("員工賬號管理菜單未就緒（需 type=2 且 system_code=merchant）");
        }
    }

    /**
     * 三个演示集团角色按新白名单重授（只覆盖白名单四个系统内的授权行，scoped delete + insert）。
     * <p>动作一律取「想要的动作 ∩ sys_menu.actions」，交集为空则回落到 view：宁少授一个动作，
     * 也不写出一条后端不认的授权行。
     */
    private int reseedMerchantRoleGrants() {
        return reseedMerchantRoles(merchantGrantRolesV2(), "'delivery', 'groupbuy', 'supermarket', 'seller'");
    }

    /** 批次6 第二步的演示角色授权面（历史口径；存量库已被 v3 收敛为商家經營，保留供全新库重放） */
    private static Object[][] merchantGrantRolesV2() {
        // {角色编码, 新描述, String[] "menuKey:actions"}
        return new Object[][]{
                {"MG_GROUP_OPERATOR", "集團側經營權限：外賣/團購/超市/商家經營的門店、商品、訂單與報表查看", new String[]{
                        "delivery-store-list:view,export", "delivery-product-list:view",
                        "delivery-order-list:view,export", "delivery-refund-order:view",
                        "groupbuy-store-list:view", "groupbuy-product-list:view",
                        "groupbuy-order-list:view,export", "groupbuy-verification:view", "groupbuy-review:view",
                        "supermarket-store-list:view", "supermarket-product-list:view",
                        "supermarket-order-list:view,export", "supermarket-refund-order:view",
                        "promotion-sales-config:view", "promotion-report-overview:view",
                        "promotion-report-order:view", "promotion-report-compare:view"}},
                {"MG_STORE_MANAGER", "維護本門店的商品與訂單，不含集團級配置", new String[]{
                        "delivery-product-list:view,create,edit,shelf", "delivery-order-list:view,export",
                        "supermarket-product-list:view,edit", "supermarket-order-list:view,export"}},
                {"MG_FINANCE_RECONCILE", "查看四個系統的訂單與退款台账以對賬，不可改商品", new String[]{
                        "delivery-order-list:view,export", "delivery-refund-order:view,export",
                        "groupbuy-order-list:view,export", "groupbuy-verification:view,export",
                        "supermarket-order-list:view,export", "supermarket-refund-order:view,export"}},
        };
    }

    /**
     * 按给定角色表重授：只覆盖 systemsCsv 范围内的菜单授权与系统准入，不动其它系统。
     * <p>systemsCsv 是代码里的常量字面量（带引号的逗号列表），不是用户输入。
     */
    private int reseedMerchantRoles(Object[][] roles, String systemsCsv) {
        Map<String, List<String>> allowedByKey = new LinkedHashMap<>();
        Map<String, Long> idByKey = new LinkedHashMap<>();
        Map<String, String> systemByKey = new LinkedHashMap<>();
        jdbcTemplate.query(
                "SELECT id, menu_key, system_code, actions FROM sys_menu WHERE deleted = 0 AND type = 2 "
                        + "AND system_code IN (" + systemsCsv + ")",
                rs -> {
                    String key = rs.getString("menu_key");
                    idByKey.put(key, rs.getLong("id"));
                    systemByKey.put(key, rs.getString("system_code"));
                    List<String> parsed = JsonUtils.parseStringList(rs.getString("actions"));
                    allowedByKey.put(key, parsed == null ? List.of("view") : parsed);
                });
        int reseeded = 0;
        for (Object[] role : roles) {
            String code = (String) role[0];
            Long roleId = jdbcTemplate.queryForObject(
                    "SELECT id FROM sys_role WHERE code = ? AND role_scope = 2 AND deleted = 0 LIMIT 1",
                    Long.class, code);
            if (roleId == null) {
                continue;
            }
            jdbcTemplate.update("UPDATE sys_role SET description = ?, updated_by = 'system' WHERE id = ?",
                    role[1], roleId);
            List<Long> scopedMenuIds = new ArrayList<>(idByKey.values());
            if (!scopedMenuIds.isEmpty()) {
                String marks = scopedMenuIds.stream().map(id -> "?").collect(Collectors.joining(","));
                jdbcTemplate.update("DELETE FROM sys_role_menu WHERE role_id = ? AND menu_id IN (" + marks + ")",
                        concatArgs(roleId, scopedMenuIds));
            }
            Set<String> grantedSystems = new LinkedHashSet<>();
            for (String grant : (String[]) role[2]) {
                String[] parts = grant.split(":", 2);
                Long menuId = idByKey.get(parts[0]);
                if (menuId == null) {
                    continue;
                }
                List<String> allowed = allowedByKey.getOrDefault(parts[0], List.of("view"));
                List<String> wanted = Arrays.stream(parts[1].split(",")).map(String::trim)
                        .filter(allowed::contains).collect(Collectors.toList());
                if (wanted.isEmpty()) {
                    wanted = List.of("view");
                }
                jdbcTemplate.update("INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions) VALUES (?, ?, ?)",
                        roleId, menuId, JsonUtils.toJson(wanted));
                grantedSystems.add(systemByKey.get(parts[0]));
            }
            // 准入按实授系统重算：先删白名单四个系统的旧行，再按本次实授补（不动其它系统）
            jdbcTemplate.update("DELETE FROM sys_role_system WHERE role_id = ? "
                    + "AND system_code IN (" + systemsCsv + ")", roleId);
            for (String system : grantedSystems) {
                jdbcTemplate.update("INSERT IGNORE INTO sys_role_system (role_id, system_code) VALUES (?, ?)",
                        roleId, system);
            }
            reseeded++;
        }
        return reseeded;
    }

    private static Object[] concatArgs(Object first, List<Long> rest) {
        Object[] args = new Object[rest.size() + 1];
        args[0] = first;
        for (int i = 0; i < rest.size(); i++) {
            args[i + 1] = rest.get(i);
        }
        return args;
    }

    /**
     * 商家可授面收敛到商家經營（2026-12-14 用户定版：这里配置的员工只登录商家經營）。
     * <p>只清外賣/團購/超市/商家中台四类授权与准入。平台各模块给所有角色补的基线授权（rdm/meeting/cpm 等）
     * 不动：它们每次启动都会被初始化器补回，删了也留不住；而商家登录侧的权限判定只认 seller 白名单，
     * 持有平台基线授权对商家令牌没有任何效果。
     */
    private void migrateMerchantGrantScopeV3() {
        int removedGrants = jdbcTemplate.update(
                "DELETE rm FROM sys_role_menu rm JOIN sys_menu m ON m.id = rm.menu_id "
                        + "JOIN sys_role r ON r.id = rm.role_id "
                        + "WHERE r.role_scope = 2 AND r.deleted = 0 "
                        + "AND m.system_code IN ('delivery', 'groupbuy', 'supermarket', 'merchant')");
        int removedAccess = jdbcTemplate.update(
                "DELETE rs FROM sys_role_system rs JOIN sys_role r ON r.id = rs.role_id "
                        + "WHERE r.role_scope = 2 AND r.deleted = 0 "
                        + "AND rs.system_code IN ('delivery', 'groupbuy', 'supermarket', 'merchant')");
        int reseeded = reseedMerchantRoles(merchantGrantRolesV3(), "'seller'");
        log.info("商家可授面收敛到商家經營：清除非 seller 授权 {} 条 / 准入 {} 条，重授演示角色 {} 个",
                removedGrants, removedAccess, reseeded);
    }

    /** 商家經營口径下的三个演示角色：集团运营可下单与看报表，店长可为本门店下单，财务只对账 */
    private static Object[][] merchantGrantRolesV3() {
        // {角色编码, 新描述, String[] "menuKey:actions"}
        return new Object[][]{
                {"MG_GROUP_OPERATOR", "集團側經營權限：商家經營的隨心推下單與報表查看", new String[]{
                        "promotion-sales-config:view,create,export", "promotion-sales-insights:view,export",
                        "promotion-sales-gift:view,export",
                        "promotion-report-overview:view,export", "promotion-report-order:view,export",
                        "promotion-report-compare:view,export"}},
                {"MG_STORE_MANAGER", "門店側經營權限：為本門店下單買廣告並查看報表", new String[]{
                        "promotion-sales-config:view,create,export", "promotion-sales-insights:view,export",
                        "promotion-sales-gift:view,export",
                        "promotion-report-overview:view,export", "promotion-report-order:view,export"}},
                {"MG_FINANCE_RECONCILE", "查看商家經營的訂單效果報表以對賬，不可下單", new String[]{
                        "promotion-report-overview:view,export", "promotion-report-order:view,export"}},
        };
    }

    /** 后置校验：集團角色不得再持有外賣/團購/超市/商家中台的授权与准入（fail-closed） */
    private void verifyMerchantGrantScopeV3() {
        Long leftoverGrants = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_role_menu rm JOIN sys_menu m ON m.id = rm.menu_id "
                        + "JOIN sys_role r ON r.id = rm.role_id "
                        + "WHERE r.role_scope = 2 AND r.deleted = 0 "
                        + "AND m.system_code IN ('delivery', 'groupbuy', 'supermarket', 'merchant')", Long.class);
        Long leftoverAccess = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_role_system rs JOIN sys_role r ON r.id = rs.role_id "
                        + "WHERE r.role_scope = 2 AND r.deleted = 0 "
                        + "AND rs.system_code IN ('delivery', 'groupbuy', 'supermarket', 'merchant')", Long.class);
        if ((leftoverGrants != null && leftoverGrants > 0) || (leftoverAccess != null && leftoverAccess > 0)) {
            throw new IllegalStateException("集團角色仍持有非商家經營系統的授權：" + leftoverGrants
                    + " 条菜单授权 / " + leftoverAccess + " 条准入");
        }
    }

    /**
     * 后置校验：集团角色不得再持有商家中台的菜单授权与准入。
     * <p>fail-closed 的理由与 role_scope 那次一样：这两类行如果残留，不会报错、不会警告，
     * 只会让商家员工登录后安静地多出平台侧菜单。
     */
    private void verifyMerchantGrantScopeV2() {
        Long leftoverGrants = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_role_menu rm JOIN sys_menu m ON m.id = rm.menu_id "
                        + "JOIN sys_role r ON r.id = rm.role_id "
                        + "WHERE r.role_scope = 2 AND r.deleted = 0 AND m.system_code = 'merchant'", Long.class);
        Long leftoverAccess = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_role_system rs JOIN sys_role r ON r.id = rs.role_id "
                        + "WHERE r.role_scope = 2 AND r.deleted = 0 AND rs.system_code = 'merchant'", Long.class);
        if ((leftoverGrants != null && leftoverGrants > 0) || (leftoverAccess != null && leftoverAccess > 0)) {
            throw new IllegalStateException("集團角色仍持有商家中台授权：" + leftoverGrants
                    + " 条菜单授权 / " + leftoverAccess + " 条准入");
        }
    }

    /**
     * 回填商家經營系統（seller）菜单的 {@code sys_menu.actions}。
     * <p>背景：集團權限入口的可授系统面已扩到 seller（RoleScopes.MERCHANT_GRANTABLE_SYSTEMS），
     * 而这 5 个菜单的 actions 至今为 NULL——服务层会把可授动作回退成仅 view，
     * 商家角色拿不到「店鋪隨心推」的下单/导出能力，等于扩了面却没用。
     * <p>动作集逐字对齐前端真值 {@code MENU_ACTIONS_MAP}（两侧不一致会让授权中心勾不到）。
     * {@code promotion-report-group} 是目录节点，无页面也不开放授权。
     * <p>与商家中台同一口径：只填 NULL/空值，不覆盖管理员在菜單配置里改过的动作集。
     */
    private void backfillSellerMenuActions() {
        Map<String, String> actionsByMenu = new LinkedHashMap<>();
        actionsByMenu.put("promotion-sales-config", "view,create,edit,delete,export");
        actionsByMenu.put("promotion-sales-insights", "view,export");
        actionsByMenu.put("promotion-sales-gift", "view,export");
        actionsByMenu.put("promotion-report-overview", "view,export");
        actionsByMenu.put("promotion-report-order", "view,export");
        actionsByMenu.put("promotion-report-compare", "view,export");
        int filled = 0;
        for (Map.Entry<String, String> entry : actionsByMenu.entrySet()) {
            List<String> actions = List.of(entry.getValue().split(","));
            filled += jdbcTemplate.update(
                    "UPDATE sys_menu SET actions = ? WHERE menu_key = ? AND system_code = 'seller' AND deleted = 0 "
                            + "AND (actions IS NULL OR actions = '' OR actions = '[]')",
                    JsonUtils.toJson(actions), entry.getKey());
        }
        // 存量持有 seller 菜单的角色必须同时有系统准入，否则菜单可见但进不去
        int access = jdbcTemplate.update(
                "INSERT IGNORE INTO sys_role_system (role_id, system_code) "
                        + "SELECT DISTINCT rm.role_id, 'seller' FROM sys_role_menu rm "
                        + "JOIN sys_menu m ON m.id = rm.menu_id AND m.system_code = 'seller' AND m.deleted = 0 "
                        + "JOIN sys_role r ON r.id = rm.role_id AND r.deleted = 0 AND r.status = 1 "
                        + "WHERE r.code <> 'admin'");
        if (filled > 0 || access > 0) {
            log.info("已回填商家經營菜单可授动作 {} 个，反推补 seller 系统准入 {} 条", filled, access);
        }
    }

    /**
     * 后置校验：四个 seller 页面菜单都拿到动作集才记版本。
     * <p>fail-closed 的理由：动作集缺失时入口不会报错，只会默默退化成“只能授 view”，
     * 这种静默降级比直接失败更难发现。
     */
    private void verifySellerMenuActions() {
        Long missing = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu WHERE system_code = 'seller' AND deleted = 0 "
                        + "AND menu_key IN ('promotion-sales-config', 'promotion-sales-insights', 'promotion-sales-gift', 'promotion-report-overview', "
                        + "'promotion-report-order', 'promotion-report-compare') "
                        + "AND (actions IS NULL OR actions = '' OR actions = '[]')", Long.class);
        if (missing != null && missing > 0) {
            throw new IllegalStateException("仍有 " + missing + " 个商家經營菜单未拿到可授动作集");
        }
    }

    /**
     * 后置校验：列存在、且 NOT NULL DEFAULT 1。
     * <p>为何连默认值一起校：若列可空或默认为 2，存量平台角色会默默被划给商家中台入口，
     * 相当于一次结构迁移就把平台角色的可写句柄交给商家侧管理员，必须 fail-closed。
     */
    private void verifyMerchantRoleScope() {
        if (!columnExists("sys_role", "role_scope")) {
            throw new IllegalStateException("sys_role.role_scope 列未就绪");
        }
        Integer platformByDefault = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_role' "
                        + "AND COLUMN_NAME = 'role_scope' AND IS_NULLABLE = 'NO' AND COLUMN_DEFAULT = '1'",
                Integer.class);
        if (platformByDefault == null || platformByDefault == 0) {
            throw new IllegalStateException(
                    "sys_role.role_scope 必须 NOT NULL DEFAULT 1（防止存量平台角色被默认划给商家中台入口）");
        }
    }

    /**
     * 集團側角色种子（按 code 幂等）：已存在则整体跳过，不刷授权，避免覆盖管理员在授权中心做过的调整。
     * <p>只授商家中台（system_code=merchant）菜单，并补 sys_role_system 准入；
     * data_scope 固定 1=仅本人，self_service_requestable 固定 0（不进门户自助目录）。
     */
    private void seedMerchantGroupRoles() {
        Map<String, Long> menuIdByKey = new LinkedHashMap<>();
        jdbcTemplate.query(
                "SELECT id, menu_key FROM sys_menu WHERE system_code = 'merchant' AND deleted = 0",
                rs -> {
                    menuIdByKey.put(rs.getString("menu_key"), rs.getLong("id"));
                });
        if (menuIdByKey.isEmpty()) {
            log.warn("未查到商家中台菜单，跳過集團側角色种子写入");
            return;
        }
        // {角色编码, 角色名称, 角色描述, String[] 菜单授权 "menuKey:actions"}
        Object[][] roles = {
                {"MG_GROUP_OPERATOR", "集團運營主管", "集團側全量運營權限，可管理門店、合同、品牌與商家意見", new String[]{
                        "merchant-group-list:view", "store-info-list:view,edit,export",
                        "contract-list:view,create,export,terminate", "brand-list:view,create,edit,delete",
                        "merchant-settle-list:view,copy,follow", "merchant-unsettled-list:view,edit,delete",
                        "merchant-feedback-list:view,handle"}},
                {"MG_STORE_MANAGER", "門店店长", "僅可維護本門店基礎信息，不含合同與品牌治理", new String[]{
                        "store-info-list:view,edit"}},
                {"MG_FINANCE_RECONCILE", "財務對賬專員", "查看合同與商家意見以便對賬，不可終止合同", new String[]{
                        "merchant-group-list:view", "contract-list:view", "merchant-feedback-list:view"}},
        };
        int seeded = 0;
        for (Object[] role : roles) {
            String code = (String) role[0];
            Integer exists = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM sys_role WHERE code = ?", Integer.class, code);
            if (exists != null && exists > 0) {
                continue;
            }
            jdbcTemplate.update(
                    "INSERT INTO sys_role (name, code, description, self_service_requestable, role_scope, data_scope, "
                            + "status, updated_by, deleted) VALUES (?, ?, ?, 0, 2, 1, 1, 'system', 0)",
                    role[1], code, role[2]);
            Long roleId = jdbcTemplate.queryForObject(
                    "SELECT id FROM sys_role WHERE code = ? LIMIT 1", Long.class, code);
            if (roleId == null) {
                continue;
            }
            for (String grant : (String[]) role[3]) {
                int split = grant.indexOf(':');
                String menuKey = grant.substring(0, split);
                Long menuId = menuIdByKey.get(menuKey);
                if (menuId == null) {
                    // 菜单被下线/改名时只跳过该项，不能凭 menuKey 自动建占位菜单（那会把治理入口造出真菜单）
                    log.warn("集團側角色 {} 的种子授权菜单 {} 不存在，跳过该项", code, menuKey);
                    continue;
                }
                List<String> actions = List.of(grant.substring(split + 1).split(","));
                jdbcTemplate.update(
                        "INSERT INTO sys_role_menu (role_id, menu_id, actions) VALUES (?, ?, ?)",
                        roleId, menuId, JsonUtils.toJson(actions));
            }
            jdbcTemplate.update("INSERT IGNORE INTO sys_role_system (role_id, system_code) VALUES (?, 'merchant')", roleId);
            seeded++;
        }
        if (seeded > 0) {
            log.info("已种子化 {} 个集團側角色（role_scope=2）", seeded);
        }
    }

    /**
     * 后置校验：列存在、且 NOT NULL DEFAULT 0。
     * <p>为何连默认值一起校：若列可空或默认为 1，存量角色会默默变成「已开放自助申请」，
     * 等于一次结构迁移就把全量角色暴露到门户目录——这是权限面变更，必须 fail-closed。
     */
    private void verifyRoleSelfServiceColumn() {
        if (!columnExists("sys_role", "self_service_requestable")) {
            throw new IllegalStateException("sys_role.self_service_requestable 列未就绪");
        }
        Integer closedByDefault = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_role' "
                        + "AND COLUMN_NAME = 'self_service_requestable' "
                        + "AND IS_NULLABLE = 'NO' AND COLUMN_DEFAULT = '0'",
                Integer.class);
        if (closedByDefault == null || closedByDefault == 0) {
            throw new IllegalStateException(
                    "sys_role.self_service_requestable 必须 NOT NULL DEFAULT 0（防止存量角色被默认开放自助申请）");
        }
    }

    /**
     * 158: 交接单增加「接收人类型」字段（employee=员工 / department=部门）, 幂等
     */
    private void migrateEamHandoverReceiverType() {
        addColumnIfAbsent("biz_eam_handover", "receiver_type",
                "ALTER TABLE biz_eam_handover ADD COLUMN receiver_type VARCHAR(20) NOT NULL DEFAULT 'employee' "
                        + "COMMENT '接收人类型：employee=员工 / department=部门' AFTER to_department");
    }

    /** 系统菜单配置表: 不存在则创建, 存在则补充新列并确保 menu_key 唯一 */
    private void migrateMenuTable() {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_menu'",
                Integer.class);
        if (count == null || count == 0) {
            jdbcTemplate.execute(
                    "CREATE TABLE sys_menu ("
                            + "id BIGINT PRIMARY KEY AUTO_INCREMENT, "
                            + "parent_id BIGINT NULL COMMENT '父菜单ID, 顶级为 NULL', "
                            + "menu_key VARCHAR(64) NOT NULL COMMENT '菜单标识, 用于权限判断与前端路由key', "
                            + "name VARCHAR(50) NOT NULL COMMENT '菜单名称', "
                            + "name_en VARCHAR(100) NULL COMMENT '菜单英文名称', "
                            + "path VARCHAR(200) NULL COMMENT '路由路径', "
                            + "component VARCHAR(200) NULL COMMENT '前端组件路径', "
                            + "icon VARCHAR(100) NULL COMMENT '图标', "
                            + "type TINYINT NULL COMMENT '类型: 1=目录 2=菜单 3=按钮', "
                            + "sort_order INT DEFAULT 0 COMMENT '排序', "
                            + "actions TEXT NULL COMMENT '可用操作 JSON数组: [\"view\",\"create\",\"edit\",\"delete\"]', "
                            + "status TINYINT DEFAULT 1 COMMENT '状态: 1=启用 0=停用', "
                            + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', "
                            + "deleted TINYINT DEFAULT 0 COMMENT '逻辑删除', "
                            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                            + "UNIQUE INDEX uk_menu_key (menu_key)"
                            + ") COMMENT='系统菜单配置表'");
            log.info("已自动创建菜单配置表 sys_menu");
            return;
        }

        // 兼容 01_init_system.sql 旧结构: 补充新列
        addColumnIfAbsent("sys_menu", "menu_key",
                "ALTER TABLE sys_menu ADD COLUMN menu_key VARCHAR(64) NULL COMMENT '菜单标识, 用于权限判断与前端路由key' AFTER parent_id");
        addColumnIfAbsent("sys_menu", "component",
                "ALTER TABLE sys_menu ADD COLUMN component VARCHAR(200) NULL COMMENT '前端组件路径' AFTER path");
        addColumnIfAbsent("sys_menu", "actions",
                "ALTER TABLE sys_menu ADD COLUMN actions TEXT NULL COMMENT '可用操作 JSON数组' AFTER sort_order");
        addColumnIfAbsent("sys_menu", "updated_by",
                "ALTER TABLE sys_menu ADD COLUMN updated_by VARCHAR(64) NULL COMMENT '最后更新人' AFTER status");
        addColumnIfAbsent("sys_menu", "name_en",
                "ALTER TABLE sys_menu ADD COLUMN name_en VARCHAR(100) NULL COMMENT '菜单英文名称' AFTER name");

        // 为存量数据生成 menu_key, 避免后续非空约束与唯一索引失败
        jdbcTemplate.update(
                "UPDATE sys_menu SET menu_key = CONCAT('menu_', id) "
                        + "WHERE menu_key IS NULL OR menu_key = ''");
        // 处理可能存在的 menu_key 重复(保留 id 最小者)
        jdbcTemplate.update(
                "UPDATE sys_menu m2 JOIN sys_menu m1 ON m1.id < m2.id AND m1.menu_key = m2.menu_key "
                        + "SET m2.menu_key = CONCAT(m2.menu_key, '_', m2.id)");

        jdbcTemplate.update(
                "ALTER TABLE sys_menu MODIFY COLUMN menu_key VARCHAR(64) NOT NULL "
                        + "COMMENT '菜单标识, 用于权限判断与前端路由key'");

        Integer indexCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.STATISTICS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_menu' AND INDEX_NAME = 'uk_menu_key'",
                Integer.class);
        if (indexCount == null || indexCount == 0) {
            jdbcTemplate.execute("ALTER TABLE sys_menu ADD UNIQUE INDEX uk_menu_key (menu_key)");
        }
        seedMenuEnglishNames();
    }

    /** 菜单多语言: 按 menu_key 回填英文名称 (仅填充未配置的, 不覆盖人工修改), 与 sql/18_menu_i18n.sql 保持一致 */
    private void seedMenuEnglishNames() {
        Map<String, String> enNames = Map.ofEntries(
                Map.entry("home", "Home"),
                Map.entry("merchant_group", "Merchant Group"),
                Map.entry("merchant-group-list", "Group List"),
                Map.entry("store-list", "Store Management"),
                Map.entry("merchant-group-root", "Group Management"),
                Map.entry("contract-list", "Contract Management"),
                Map.entry("brand-list", "Brand Library"),
                Map.entry("store-info-list", "Store List"),
                Map.entry("merchant-settle-list", "Merchant Onboarding"),
                Map.entry("merchant-unsettled-list", "Not Onboarded"),
                Map.entry("merchant-feedback-list", "Merchant Feedback"),
                Map.entry("merchant-staff-root", "Staff Management"),
                Map.entry("merchant-employee-account", "Staff Accounts"),
                Map.entry("delivery-store-mgmt", "Store Management"),
                Map.entry("delivery-product-mgmt", "Product Management"),
                Map.entry("delivery-order-center", "Order Center"),
                Map.entry("groupbuy-store-mgmt", "Store Management"),
                Map.entry("groupbuy-product-mgmt", "Product Management"),
                Map.entry("groupbuy-order-center", "Order Center"),
                Map.entry("supermarket-store-mgmt", "Store Management"),
                Map.entry("supermarket-product-mgmt", "Product Management"),
                Map.entry("supermarket-order-center", "Order Center"),
                Map.entry("merchant_promotion", "Merchant Promotion Tools"),
                Map.entry("promotion-dashboard", "Dashboard"),
                Map.entry("promotion-algorithm", "Algorithm Library"),
                Map.entry("promotion-slot-config", "Feed Strategy"),
                Map.entry("promotion-waterfall", "Sales Pricing"),
                Map.entry("gift-manage", "Gift Management"),
                Map.entry("gift-detail", "Promotion Gifts"),
                Map.entry("gift-consume-detail", "Consumption Details"),
                Map.entry("gift-exclusive", "Exclusive Gifts"),
                Map.entry("ad-sales", "Ad Placement"),
                Map.entry("promotion-word-library", MENU_ALGO_WORD_LIBRARY_NAME_EN),
                Map.entry("traffic-sandbox", "Experiment Sandbox"),
                Map.entry("waterfall-simulation", "Waterfall Simulation"),
                Map.entry("algorithm-simulation", "Algorithm Simulation"),
                Map.entry("merchant-score-insight", "Merchant Weighted Score"),
                Map.entry("merchant-promotion-diagnose", "Promotion Diagnosis"),
                Map.entry("promotion-tool", "Promotion Pass"),
                Map.entry("promotion_tool", "Promotion Pass"),
                Map.entry("promotion-sales-group", "Store Boost"),
                Map.entry("promotion-sales-config", "Store Promotion"),
                Map.entry("promotion-sales-insights", "Credits Details"),
                Map.entry("promotion-sales-gift", "Gift Details"),
                Map.entry("promotion-report-group", "Report Analysis"),
                Map.entry("promotion-report-overview", "Overview"),
                Map.entry("promotion-report-order", "Order Report"),
                Map.entry("promotion-report-compare", "Type Comparison"),
                Map.entry("search", "Search Management"),
                Map.entry("search-config-new", "Search Config"),
                Map.entry("global-config", "Global Config"),
                Map.entry("channel-strategy", "Dimension Strategy"),
                Map.entry("search-guide", "Search Guide"),
                Map.entry("hint-config", "Hint Config"),
                Map.entry("hot-search-config", "Hot Search Config"),
                Map.entry("search-weight-config", "Weight Control"),
                Map.entry("search-library", "Search Library"),
                Map.entry("config-release", "Config Release"),
                Map.entry("word-segmentation", "Word Segmentation"),
                Map.entry("synonym-config", "Synonym Library"),
                Map.entry("hot-search-library", "Hot Search Library"),
                Map.entry("stop-words", "Stop Words"),
                Map.entry("search-verify-group", "Verification"),
                Map.entry("search-verify", "Search Verify"),
                Map.entry("hint-verify", "Hint Verify"),
                Map.entry("hot-search-verify", "Hot Search Verify"),
                Map.entry("report", "Reports"),
                Map.entry("hint-report", "Hint Report"),
                Map.entry("hot-search-report", "Hot Search Report"),
                Map.entry("finance", "Finance"),
                Map.entry("promotion", "Promotion Funds"),
                Map.entry("account-balance", "Account Balance"),
                Map.entry("consume-risk", "Consumption Risk"),
                Map.entry("batch-query", "Batch Query"),
                Map.entry("detail-query", "Detail Query"),
                Map.entry("merchant-reconcile", "Merchant Reconciliation"),
                Map.entry("writeoff-reconcile", "Write-off Reconciliation"),
                Map.entry("debt-reconcile", "Debt Reconciliation"),
                Map.entry("approval", "Approval Management"),
                Map.entry("approval-center", "Approval Center"),
                Map.entry("hr", "Group HR"),
                Map.entry("employee-management", "Employee Management"),
                Map.entry("hr-dict", "HR Dictionary"),
                Map.entry("contract-ledger", "Contract Ledger"),
                Map.entry("hr-certificate", "Certificate Issuance"),
                Map.entry("org-center", "Organization Management"),
                Map.entry("ess-center", "Employee Self-Service"),
                Map.entry("ess-leave", "My Leave"),
                Map.entry("ess-requests", "My Requests"),
                Map.entry("ess-profile", "My Profile"),
                Map.entry("ess-certificate", "Certificates"),
                Map.entry("org-structure", "Department Structure"),
                Map.entry("position-management", "Position"),
                Map.entry("login-log", "Employee Activity"),
                Map.entry("hr-onboarding", "Onboarding"),
                Map.entry("hr-regularization", "Regularization"),
                Map.entry("hr-transfer", "Transfer"),
                Map.entry("hr-dimission", "Dimission"),
                Map.entry("hr-leave", "Leave Requests"),
                Map.entry("hr-leave-quota", "Leave Balances"),
                Map.entry("hr-profile", "Employee Profile"),
                Map.entry("hr-lifecycle", "Employee Lifecycle"),
                Map.entry("hr-config", "HR Config"),
                // 到店业务(团购)
                Map.entry("group-purchase", MENU_GROUP_PURCHASE_NAME_EN),
                Map.entry("group-purchase-dashboard", "Flash Sale Overview"),
                Map.entry("flash-sale-stats", "Flash Sale Stats"),
                Map.entry("flash-sale-price", "Macau Flash Sale Price"),
                Map.entry("permission", "Permission Management"),
                Map.entry("role-management", "Role Management"),
                Map.entry("function-permission", "Function Authorization"),
                Map.entry("data-permission", "Data Authorization"),
                Map.entry("oa-center", "OA Center"),
                Map.entry("oa-requests", "Workflow Items"),
                Map.entry("process-center", "Process Center"),
                Map.entry("system-config", "System Config"),
                Map.entry("menu-config", "Menu Config"),
                Map.entry("i18n-center", "i18n Management"),
                Map.entry("translation-manage", "Translation Workbench"),
                Map.entry("i18n-language", "Language Config"),
                Map.entry("i18n-import-export", "Import & Export"),
                Map.entry("i18n-mt-engine", "MT Engine"),
                Map.entry("i18n-dashboard", "Translation Dashboard"),
                Map.entry("billing-territory-config", "Territory & Currency Configuration"),
               Map.entry("rule-config", "Rule Overview"),
                Map.entry("rule-center", "Rule Center"),
                Map.entry("rule-ad-sales", MENU_RULE_AD_SALES_NAME_EN),
                Map.entry("rule-gift", "Gift Rules"),
                Map.entry("rule-security", "Security Rules"),
                Map.entry("rule-algorithm", "Algorithm Rules"),
                Map.entry("rule-seq", "ID Sequence Rules"),
                Map.entry("rule-meal-slot", "Meal Period Rules"),
                Map.entry("workflow-config", "Workflow Config"),
                Map.entry("version-history", "Version History"),
                                Map.entry("notification-config", "Notification Channels"),
                Map.entry("ai-assistant", "AI Center (AI)"),
                Map.entry("ai_model_hub", "Model Access"),
                Map.entry("ai_quota_auth", "Authorization & Quota"),
                Map.entry("ai-operation-auth", "AI Operation Authorization"),
                Map.entry("ai_usage_stats", "Energy Statistics"),
                Map.entry("ai_energy_detail", "Energy Detail"),
                Map.entry("ai_energy_control", "Energy Control"),
                Map.entry("ai-energy-billing", "Energy & Billing"),
                Map.entry("ai-mcp-service", "MCP Services"),
                Map.entry("ai-access-request", "AI Access Application"),
                Map.entry("ai-conversation-audit", "Conversation Audit"),
                Map.entry("ai-emp-permission", "Employee AI Quota Overview"),
                // AI 智能中心拆分后的二级/三级菜单
                Map.entry("ai-models", "Model Management"),
                Map.entry("ai-model-provider", "Model Provider"),
                Map.entry("ai-model-list", "Model Access"),
                Map.entry("ai-auth-manage", "Model Access Control"),
                Map.entry("ai-dept-model-auth", "Dept Model Access"),
                Map.entry("ai-emp-model-auth", "Employee Model Access"),
                Map.entry("ai-quota-manage", "Quota Management"),
                Map.entry("ai-dept-quota", "Department Quota"),
                Map.entry("ai-emp-quota", "Employee Quota"),
                // 物資管理 (EAM)
                Map.entry("asset-dashboard", "Asset Dashboard"),
                Map.entry("purchase-order", "Purchase Execution"),
                Map.entry("asset-inbound", "Asset Inbound"),
                Map.entry("asset-flow-ops", "Asset Operations"),
                Map.entry("asset-list", "Asset Ledger"),
                Map.entry("asset-claim", "Asset Claim"),
                Map.entry("asset-borrow", "Asset Borrow"),
                Map.entry("asset-return", "Return Asset"),
                Map.entry("asset-transfer-list", "Transfer Asset"),
                Map.entry("asset-handover", "Handover Asset"),
                Map.entry("asset-repair", "Asset Repair"),
                Map.entry("asset-loss", "Lost Asset"),
                Map.entry("asset-compensation", "Damage Compensation"),
                Map.entry("asset-scrap", "Scrap Asset"),
                Map.entry("asset-inventory", "Inventory Asset"),
                Map.entry("asset-flow", "Asset Change History"),
                Map.entry("eam-procurement", "Procurement & Supply"),
                Map.entry("asset-basic", "Master Data"),
                Map.entry("asset-category", "Category Library"),
                Map.entry("asset-model", "Brand Product Library"),
                Map.entry("asset-location", "Warehouse Management"),
                Map.entry("param-library", "Product Parameter Library"),
                Map.entry("asset-tag", "Asset Tag"),
                Map.entry("asset-supplier", "Supplier Management"),
                // 耗材管理（消耗品/MRO）
                Map.entry("consumable-ops", "Consumables"),
                Map.entry("consumable-dashboard", "Consumable Dashboard"),
                Map.entry("consumable-item", "Consumable Items"),
                Map.entry("consumable-claim", "Consumable Claim"),
                Map.entry("consumable-stock", "Consumable Stock"),
                Map.entry("consumable-stock-txn", "Stock Transactions"),
                Map.entry("consumable-alert", "Stock Alerts"));
        for (Map.Entry<String, String> entry : enNames.entrySet()) {
            jdbcTemplate.update(
                    "UPDATE sys_menu SET name_en = ? WHERE menu_key = ? AND (name_en IS NULL OR name_en = '')",
                    entry.getValue(), entry.getKey());
        }
    }

    /**
     * 僅把歷史默認名改為新名，運營在菜單配置裡自定義過的名稱不覆蓋；
     * 由 versionTracker.applyOnce 保証每個環境只執行一次。
     */
    private void renameMerchantScoreInsightMenu() {
        jdbcTemplate.update("UPDATE sys_menu SET name = '商家權重分排名' WHERE menu_key = 'merchant-score-insight' AND name = '商家評分透視'");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Merchant Weighted Score Ranking' WHERE menu_key = 'merchant-score-insight' AND (name_en IS NULL OR name_en = 'Merchant Score Insight')");
    }

    /**
     * 一次性迁移 (326): 「商家權重分排名」→「商家權重分」。
     * 同样只改历史默认名（上一步留下的「商家權重分排名」），運營在菜單配置裡自定義過的名稱不覆盖；
     * 英文名同理只接管上一版的默认英文名与空值。参考 SQL: sql/326_merchant_score_menu_shorten.sql
     */
    private void renameMerchantScoreInsightMenuV2() {
        jdbcTemplate.update("UPDATE sys_menu SET name = '商家權重分' WHERE menu_key = 'merchant-score-insight' AND name = '商家權重分排名'");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Merchant Weighted Score' WHERE menu_key = 'merchant-score-insight' AND (name_en IS NULL OR name_en = 'Merchant Weighted Score Ranking')");
    }

    /**
     * 一次性迁移 (345): 「詞庫管理」→「算法推薦詞庫」（英文 Word Library → Algorithm Recommendation Library）。
     * <p>菜单在「商家推廣工具」下，供算法推荐取词；与搜索运营系统的「搜索詞庫」分属两套，原名不带归属容易误读。
     * <p>只把历史默认名改成新名（name_en 同时接管空值），运营在菜单配置里自定义过的名称不覆盖；
     * menu_key 不变，权限矩阵/路由/字段配置都不受影响。参考 SQL: sql/345_promotion_word_library_menu_rename.sql
     */
    private void renamePromotionWordLibraryMenu() {
        renameMenuAndSyncTranslations("promotion-word-library",
                MENU_WORD_LIBRARY_OLD_NAME, MENU_WORD_LIBRARY_RENAMED_NAME,
                MENU_WORD_LIBRARY_OLD_NAME_EN, MENU_WORD_LIBRARY_RENAMED_NAME_EN);
    }

    /** 改名后置校验：菜单必须存在且不再是 345 前的历史默认名（运营自定义过的名字也算就绪） */
    private void verifyPromotionWordLibraryMenuRename() {
        verifyMenuNameChangedFrom("promotion-word-library", MENU_WORD_LIBRARY_OLD_NAME);
    }

    /**
     * 一次性迁移 (349): 「算法推薦詞庫」→「推薦算法詞庫」（英文 Algorithm Recommendation Library
     * → Recommendation Algorithm Library）。345 已记账的环境不会重跑，必须用独立版本键收敛存量数据。
     * 参考 SQL: sql/349_promotion_word_library_menu_word_order.sql
     */
    private void renamePromotionWordLibraryMenuV2() {
        renameMenuAndSyncTranslations("promotion-word-library",
                MENU_WORD_LIBRARY_RENAMED_NAME, MENU_ALGO_WORD_LIBRARY_NAME,
                MENU_WORD_LIBRARY_RENAMED_NAME_EN, MENU_ALGO_WORD_LIBRARY_NAME_EN);
    }

    /** 改名后置校验：菜单必须存在且不再是 349 前的默认名（运营自定义过的名字也算就绪） */
    private void verifyPromotionWordLibraryMenuRenameV2() {
        verifyMenuNameChangedFrom("promotion-word-library", MENU_WORD_LIBRARY_RENAMED_NAME);
    }

    /**
     * 一次性迁移 (354): 「團購管理」→「到店業務(團購)」，「秒殺商品登記」→「商品管理」。
     * 参考 SQL: sql/354_rename_group_purchase_product_menus.sql
     */
    private void renameGroupPurchaseProductMenus() {
        renameMenuAndSyncTranslations("group-purchase",
                MENU_GROUP_PURCHASE_OLD_NAME, MENU_GROUP_PURCHASE_NAME,
                MENU_GROUP_PURCHASE_OLD_NAME_EN, MENU_GROUP_PURCHASE_NAME_EN);
        // P3 菜单合并：flash-sale-register「商品管理」已退役到 groupbuy-product-list，不再重命名它
    }

    /** 改名后置校验：group-purchase 必须存在且不再等于上一版默认名（运营自定义名也算就绪） */
    private void verifyGroupPurchaseProductMenuRename() {
        verifyMenuNameChangedFrom("group-purchase", MENU_GROUP_PURCHASE_OLD_NAME);
    }

    /**
     * P3 菜单合并：退役「广告推荐 → 到店业务 → 商品管理」(flash-sale-register)，
     * 保留入口收敛到「商家中台 → 团购到店 → 商品列表」(groupbuy-product-list)。
     * 加法迁移：先把旧菜单的角色/部门授权复制（INSERT IGNORE，不覆盖已有）到 groupbuy-product-list，
     * 再把旧菜单软删除（deleted=1）从侧栏隐藏；不物理删行，回滚只需把 deleted 置回 0。
     */
    private void retireFlashSaleRegisterMenu() {
        Long oldId = queryMenuIdByKey("flash-sale-register");
        Long targetId = queryMenuIdByKey("groupbuy-product-list");
        if (oldId != null && targetId != null) {
            jdbcTemplate.update("INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions) "
                    + "SELECT role_id, ?, actions FROM sys_role_menu WHERE menu_id = ?", targetId, oldId);
            jdbcTemplate.update("INSERT IGNORE INTO sys_department_menu (dept_id, menu_id, actions) "
                    + "SELECT dept_id, ?, actions FROM sys_department_menu WHERE menu_id = ?", targetId, oldId);
        }
        jdbcTemplate.update("UPDATE sys_menu SET deleted = 1, updated_by = 'system' "
                + "WHERE menu_key = 'flash-sale-register' AND deleted = 0");
    }

    /** 后置校验：flash-sale-register 不再以启用态存在（queryMenuIdByKey 仅取 deleted=0）。 */
    private void verifyFlashSaleRegisterRetired() {
        if (queryMenuIdByKey("flash-sale-register") != null) {
            throw new IllegalStateException("商品管理菜单未退役：flash-sale-register 仍为启用态");
        }
    }

    /** 平台端广告销售更名为广告代投；仅接管历史默认名，运营自定义名称不覆盖。 */
    private void renameAdSalesMenu() {
        renameMenuAndSyncTranslations("ad-sales", MENU_AD_SALES_OLD_NAME, MENU_AD_SALES_RENAMED_NAME,
                MENU_AD_SALES_OLD_NAME_EN, MENU_AD_SALES_NAME_EN);
    }

    /** 平台端广告代投更名为广告投放；仅接管 414 的默认名，运营自定义名称不覆盖。 */
    private void renameAdSalesMenuV2() {
        renameMenuAndSyncTranslations("ad-sales", MENU_AD_SALES_RENAMED_NAME, MENU_AD_SALES_NAME,
                MENU_AD_SALES_NAME_EN, MENU_AD_SALES_NAME_EN);
    }

    private void verifyAdSalesMenuRename() {
        verifyMenuNameChangedFrom("ad-sales", MENU_AD_SALES_OLD_NAME);
    }

    private void verifyAdSalesMenuRenameV2() {
        verifyMenuNameChangedFrom("ad-sales", MENU_AD_SALES_RENAMED_NAME);
    }

    /** 規則中心「廣告銷售規則」随广告菜单更名为「廣告投放規則」；仅接管历史默认名，运营自定义名称不覆盖。 */
    private void renameRuleAdSalesMenu() {
        renameMenuAndSyncTranslations("rule-ad-sales", MENU_RULE_AD_SALES_OLD_NAME, MENU_RULE_AD_SALES_NAME,
                MENU_RULE_AD_SALES_OLD_NAME_EN, MENU_RULE_AD_SALES_NAME_EN);
    }

    private void verifyRuleAdSalesMenuRename() {
        verifyMenuNameChangedFrom("rule-ad-sales", MENU_RULE_AD_SALES_OLD_NAME);
    }

    /**
     * 一次性迁移 (421): 菜单更名为「廣告投放」后，库里仍写着旧名的词条对齐。
     * <p>两条链路各自的问题：
     * <ul>
     *   <li>{@code adSales.adSalesTitle}：zh-TW/en/zh-CN 由前端静态镜像每次启动刷新，但镜像里没有
     *       ja/ko/ru（TranslationDataInitializer 明确保留镜像外语言），机翻批次未重跑前界面仍显示
     *       「广告销售」的旧译，故删键退回英文 Ad Placement，下一批机翻按新名重做；</li>
     *   <li>{@code system.ads.description}：门户系统卡片说明词条，不走语言包镜像，只接管仍是
     *       旧默认文案的行，运营在「詞條管理」改过的不覆盖（删掉整行其它语言值同旧口径，交回填与机翻）。</li>
     * </ul>
     * 参考 SQL: sql/421_ad_sales_placement_wording_align.sql
     */
    private void alignAdSalesPlacementTranslations() {
        dropMachineTranslationLangs("adSales.adSalesTitle");
        rewriteLegacySystemAdsDescription();
    }

    /** 删除词条里机翻语言的旧值：行不存在或本就无这些键时不写库 */
    private void dropMachineTranslationLangs(String fieldKey) {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, translations_json FROM sys_translation WHERE field_key = ? AND deleted = 0", fieldKey);
        for (Map<String, Object> row : rows) {
            Map<String, Object> parsed = JsonUtils.parseMap((String) row.get("translations_json"));
            // parseMap 解析失败也返回空 Map，不能拿它覆盖存量译文，避免把整行洗掉。
            if (parsed.isEmpty()) {
                log.warn("词条 {} 的 translations_json 不可解析，本次跳过删键", fieldKey);
                continue;
            }
            Map<String, Object> translations = new LinkedHashMap<>(parsed);
            int removed = 0;
            for (String lang : MACHINE_TRANSLATED_LANGS) {
                if (translations.remove(lang) != null) {
                    removed++;
                }
            }
            if (removed == 0) {
                continue;
            }
            jdbcTemplate.update("UPDATE sys_translation SET translations_json = ?, updated_by = 'system' WHERE id = ?",
                    JsonUtils.toJson(translations), ((Number) row.get("id")).longValue());
            log.info("已删除词条 {} 的旧名机翻语言键 {} 个", fieldKey, removed);
        }
    }

    /** 门户系统说明词条：仅仍是旧默认文案时改写，运营自定义值不覆盖 */
    private void rewriteLegacySystemAdsDescription() {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, translations_json FROM sys_translation WHERE field_key = 'system.ads.description' AND deleted = 0");
        for (Map<String, Object> row : rows) {
            Map<String, Object> parsed = JsonUtils.parseMap((String) row.get("translations_json"));
            if (parsed.isEmpty()) {
                log.warn("词条 system.ads.description 的 translations_json 不可解析，本次跳过改写");
                continue;
            }
            if (!SYSTEM_ADS_DESC_LEGACY.equals(parsed.get("zh-TW"))) {
                continue;
            }
            Map<String, Object> translations = new LinkedHashMap<>();
            translations.put("zh-TW", SYSTEM_ADS_DESC_NAME);
            translations.put("en", SYSTEM_ADS_DESC_NAME_EN);
            translations.put("zh-CN", SYSTEM_ADS_DESC_NAME_ZH_CN);
            jdbcTemplate.update("UPDATE sys_translation SET field_name = ?, translations_json = ?, updated_by = 'system' WHERE id = ?",
                    SYSTEM_ADS_DESC_NAME, JsonUtils.toJson(translations), ((Number) row.get("id")).longValue());
            log.info("已对齐门户系统说明词条 system.ads.description: {}", SYSTEM_ADS_DESC_NAME);
        }
    }

    /** 后置校验：两条词条不得残留旧名机翻值 / 旧默认文案；行不存在不算漂移 */
    private void verifyAdSalesPlacementTranslations() {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT field_key, translations_json FROM sys_translation WHERE deleted = 0 AND field_key IN (?, ?)",
                "adSales.adSalesTitle", "system.ads.description");
        for (Map<String, Object> row : rows) {
            String fieldKey = (String) row.get("field_key");
            Map<String, Object> parsed = JsonUtils.parseMap((String) row.get("translations_json"));
            if (parsed.isEmpty()) {
                continue;
            }
            if ("adSales.adSalesTitle".equals(fieldKey)) {
                for (String lang : MACHINE_TRANSLATED_LANGS) {
                    if (parsed.containsKey(lang)) {
                        throw new IllegalStateException("词条 adSales.adSalesTitle 仍残留旧名机翻值: " + lang);
                    }
                }
            }
            if ("system.ads.description".equals(fieldKey) && SYSTEM_ADS_DESC_LEGACY.equals(parsed.get("zh-TW"))) {
                throw new IllegalStateException("词条 system.ads.description 仍为旧默认文案");
            }
        }
    }

    /** 受 helper 键缺陷影响的菜单（迁移改过名但 sys_translation.menu.* 未同步）；其余存量漂移另批治理 */
    private static final String[] MENU_TRANSLATION_REPAIR_KEYS = {
            "group-purchase", "promotion-word-library", "merchant-score-insight",
    };

    /**
     * 一次性迁移 (356): 把受影响菜单的 sys_translation.menu.* 行对齐 sys_menu 真源。
     * zh-TW/en 直接取 name/name_en；zh-CN/ja/ko/ru 旧值删除，交给启动期回填与机翻重新补齐。
     * 参考 SQL: sql/356_menu_rename_translation_repair.sql
     */
    private void repairMenuRenameTranslations() {
        for (String menuKey : MENU_TRANSLATION_REPAIR_KEYS) {
            alignMenuTranslation(menuKey);
        }
    }

    /** 单个菜单的翻译行对齐：只在确实漂移时重写，已对齐的行不碰 */
    private void alignMenuTranslation(String menuKey) {
        List<Map<String, Object>> menus = jdbcTemplate.queryForList(
                "SELECT name, name_en FROM sys_menu WHERE menu_key = ? AND deleted = 0", menuKey);
        if (menus.isEmpty()) {
            return;
        }
        String name = (String) menus.get(0).get("name");
        String nameEn = (String) menus.get(0).get("name_en");
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, translations_json FROM sys_translation WHERE field_key = ? AND deleted = 0",
                "menu." + menuKey);
        for (Map<String, Object> row : rows) {
            Map<String, Object> parsed = JsonUtils.parseMap((String) row.get("translations_json"));
            if (parsed.isEmpty()) {
                log.warn("菜单词条 menu.{} 的 translations_json 不可解析，本次跳过对齐", menuKey);
                continue;
            }
            if (Objects.equals(name, parsed.get("zh-TW")) && Objects.equals(nameEn, parsed.get("en"))
                    && parsed.size() == (StringUtils.hasText(nameEn) ? 2 : 1)) {
                continue;
            }
            Map<String, Object> translations = new LinkedHashMap<>();
            translations.put("zh-TW", name);
            if (StringUtils.hasText(nameEn)) {
                translations.put("en", nameEn);
            }
            jdbcTemplate.update("UPDATE sys_translation SET field_name = ?, translations_json = ?, updated_by = 'system' WHERE id = ?",
                    name, JsonUtils.toJson(translations), ((Number) row.get("id")).longValue());
            log.info("已对齐菜单翻译 menu.{}: zh-TW={}", menuKey, name);
        }
    }

    /** 356 后置校验：受影响菜单的 zh-TW 译文必须等于 sys_menu.name（行不存在则由 syncMenuNames 插入，不算漂移） */
    private void verifyMenuRenameTranslations() {
        for (String menuKey : MENU_TRANSLATION_REPAIR_KEYS) {
            Integer stale = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM sys_menu m"
                            + " JOIN sys_translation t ON t.field_key = CONCAT('menu.', m.menu_key) AND t.deleted = 0"
                            + " WHERE m.deleted = 0 AND m.menu_key = ?"
                            + " AND JSON_UNQUOTE(JSON_EXTRACT(t.translations_json, '$.\"zh-TW\"')) <> m.name",
                    Integer.class, menuKey);
            if (stale != null && stale > 0) {
                throw new IllegalStateException("菜单翻译未对齐真源: menu." + menuKey);
            }
        }
    }

    /**
     * 一次性迁移 (357): 全量对齐所有菜单的 sys_translation.menu.* 译文行到 sys_menu 真源。
     * 复用 356 的单键对齐逻辑（已对齐行不碰）；历史各域改名未走翻译同步的累积漂移全部收敛。
     * 参考 SQL: sql/357_menu_translation_full_align.sql
     */
    private void alignAllMenuTranslations() {
        List<String> menuKeys = jdbcTemplate.queryForList(
                "SELECT menu_key FROM sys_menu WHERE deleted = 0 AND menu_key IS NOT NULL AND menu_key <> '' ORDER BY id",
                String.class);
        int before = countMenuTranslationDrift();
        for (String menuKey : menuKeys) {
            alignMenuTranslation(menuKey);
        }
        log.info("菜单翻译全量对齐完成: 共扫描 {} 个菜单, 对齐前漂移 {} 行", menuKeys.size(), before);
    }

    /** 漂移行计数：zh-TW 译文不等于 sys_menu.name 的菜单翻译行数量 */
    private int countMenuTranslationDrift() {
        Integer stale = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu m"
                        + " JOIN sys_translation t ON t.field_key = CONCAT('menu.', m.menu_key) AND t.deleted = 0"
                        + " WHERE m.deleted = 0"
                        + " AND JSON_UNQUOTE(JSON_EXTRACT(t.translations_json, '$.\"zh-TW\"')) <> m.name",
                Integer.class);
        return stale == null ? 0 : stale;
    }

    /** 357 后置校验：全库菜单 zh-TW 译文漂移必须归零（行不存在则由 syncMenuNames 插入，不算漂移） */
    private void verifyAllMenuTranslationsAligned() {
        int stale = countMenuTranslationDrift();
        if (stale > 0) {
            throw new IllegalStateException("仍有 " + stale + " 个菜单译文未对齐 sys_menu 真源");
        }
    }

    /**
     * 只在菜单仍是历史默认名时改名，并同步菜单翻译；运营自定义名称命中 0 行时整体跳过，
     * 避免用默认中英名顶掉运营自己的命名与译文。
     */
    private void renameMenuAndSyncTranslations(String menuKey, String previousName, String newName,
                                               String previousNameEn, String newNameEn) {
        int renamed = jdbcTemplate.update(
                "UPDATE sys_menu SET name = ? WHERE menu_key = ? AND name = ?",
                newName, menuKey, previousName);
        if (renamed == 0) {
            return;
        }
        jdbcTemplate.update(
                "UPDATE sys_menu SET name_en = ? WHERE menu_key = ? AND (name_en IS NULL OR name_en = '' OR name_en = ?)",
                newNameEn, menuKey, previousNameEn);
        // 菜单名的界面真值是 sys_translation 的 menu.* 行（syncMenuNames 仅插入不更新）：
        // zh-TW/en 直接改成新名，其余语言移除旧键交给启动期的 zh-CN 回填与自动机翻重新补齐。
        // 逐键改写走 Java 侧而不是 JSON_SET/JSON_REMOVE，避开带连字符的 zh-TW 路径转义。
        // 356 修复：field_key 真源是 CONCAT('menu.', menu_key)，此前按裸 menuKey 查询永远 0 行，翻译从未同步。
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, translations_json FROM sys_translation WHERE field_key = CONCAT('menu.', ?) AND deleted = 0", menuKey);
        for (Map<String, Object> row : rows) {
            Map<String, Object> parsed = JsonUtils.parseMap((String) row.get("translations_json"));
            // parseMap 解析失败也返回空 Map，不能拿它覆盖存量译文，避免把其它语言洗掉。
            if (parsed.isEmpty()) {
                log.warn("菜单词条 menu.{} 的 translations_json 不可解析，本次跳过改名同步", menuKey);
                continue;
            }
            Map<String, Object> translations = new LinkedHashMap<>(parsed);
            translations.put("zh-TW", newName);
            translations.put("en", newNameEn);
            translations.remove("zh-CN");
            translations.remove("ja");
            translations.remove("ko");
            translations.remove("ru");
            jdbcTemplate.update("UPDATE sys_translation SET field_name = ?, translations_json = ?, updated_by = 'system' WHERE id = ?",
                    newName, JsonUtils.toJson(translations), ((Number) row.get("id")).longValue());
        }
    }

    private void verifyMenuNameChangedFrom(String menuKey, String previousName) {
        String name = queryMenuNameByKey(menuKey);
        if (name == null) {
            throw new IllegalStateException("菜单 " + menuKey + " 不存在，改名未生效");
        }
        if (previousName.equals(name)) {
            throw new IllegalStateException("菜单 " + menuKey + " 仍为历史默认名「" + previousName + "」");
        }
    }

    /**
     * 一次性迁移 (325): 「商家權重分排名」调整到「實驗沙盤」分组第一位，其余子菜单顺延。
     * seedSystemMenus 不覆盖存量 sort_order，故存量库在此强制重排；同时校正 parent，
     * 防某些环境该菜单未挂沙盘分组。只改层级与排序，不碰运营自定义名称。
     */
    private void moveMerchantScoreInsightMenuFirst() {
        Long sandboxId = queryMenuIdByKey("traffic-sandbox");
        if (sandboxId != null) {
            jdbcTemplate.update("UPDATE sys_menu SET parent_id = ? WHERE menu_key = 'merchant-score-insight' AND deleted = 0 AND parent_id != ?", sandboxId, sandboxId);
        }
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 1 WHERE menu_key = 'merchant-score-insight' AND deleted = 0 AND sort_order != 1");
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 2 WHERE menu_key = 'waterfall-simulation' AND deleted = 0 AND sort_order != 2");
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 3 WHERE menu_key = 'algorithm-simulation' AND deleted = 0 AND sort_order != 3");
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 4 WHERE menu_key = 'merchant-promotion-diagnose' AND deleted = 0 AND sort_order != 4");
    }

    /**
     * 一次性调整 (随 V_MENU_SEED v6 执行):
     * - 新增「能耗与账单」二级目录，将能耗统计/能耗明细降级为三级
     * - 硬删除 ai_energy_control 菜单及角色/部门关联权限（seedSystemMenus 只增不删，需在此显式清理）
     */
    private void adjustAiCenterMenus() {
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'AI Center (AI)' WHERE menu_key = 'ai-assistant'");
        // 新增「能耗与账单」二级目录，将能耗统计/能耗明细降级为三级
        Long billingId = queryMenuIdByKey("ai-energy-billing");
        Long assistantId = queryMenuIdByKey("ai-assistant");
        if (billingId == null && assistantId != null) {
            jdbcTemplate.update(
                "INSERT INTO sys_menu (parent_id, menu_key, name, path, component, icon, type, sort_order, actions, status, updated_by, deleted) "
                + "VALUES (?, 'ai-energy-billing', '能耗與賬單', NULL, NULL, 'ThunderboltOutlined', 1, 5, '[\"view\"]', 1, 'system', 0)",
                assistantId);
            billingId = queryMenuIdByKey("ai-energy-billing");
            log.info("已新增能耗與賬單目录菜单 (id={})", billingId);
        }
        if (billingId != null) {
            jdbcTemplate.update("UPDATE sys_menu SET parent_id = ?, sort_order = 1, name_en = 'Energy Statistics' WHERE menu_key = 'ai_usage_stats' AND parent_id != ?", billingId, billingId);
            jdbcTemplate.update("UPDATE sys_menu SET parent_id = ?, sort_order = 2, name_en = 'Energy Detail' WHERE menu_key = 'ai_energy_detail' AND parent_id != ?", billingId, billingId);
            jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Energy & Billing' WHERE menu_key = 'ai-energy-billing' AND (name_en IS NULL OR name_en = '')");
        }
        // 删除能耗管控菜单及关联权限
        Long controlId = queryMenuIdByKey("ai_energy_control");
        if (controlId != null) {
            jdbcTemplate.update("DELETE FROM sys_role_menu WHERE menu_id = ?", controlId);
            jdbcTemplate.update("DELETE FROM sys_department_menu WHERE menu_id = ?", controlId);
            jdbcTemplate.update("DELETE FROM sys_menu WHERE id = ?", controlId);
            log.info("已删除无用的能耗管控菜单 (id={})", controlId);
        }
        // v16: 设置 OA 中心图标，修正 permission/system-config 排序
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'SolutionOutlined' WHERE menu_key = 'oa-center' AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'FileTextOutlined' WHERE menu_key = 'oa-requests' AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'AppstoreOutlined' WHERE menu_key = 'process-center' AND (icon IS NULL OR icon = '')");
        // v21: 对齐开发环境顶级菜单顺序（智能中心AI=7, 团购管理=8, 集团人事=9, 物资管理=10, OA中心=11, 权限管理=12, 系统配置=13）
        // 生产库曾由 71_fix_menu_tree_structure.sql 将 group-purchase 设为 7 且 seedSystemMenus 不覆盖已有排序，需强制纠正
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 7 WHERE menu_key = 'ai-assistant' AND sort_order != 7");
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 8 WHERE menu_key = 'group-purchase' AND sort_order != 8");
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 9 WHERE menu_key = 'hr' AND sort_order != 9");
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 10 WHERE menu_key = 'asset-management' AND sort_order != 10");
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 11 WHERE menu_key = 'oa-center' AND sort_order != 11");
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 12 WHERE menu_key = 'permission' AND sort_order != 12");
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 13 WHERE menu_key = 'system-config' AND sort_order != 13");
        // v22: OA中心子菜单排序修正（107 SQL 曾将 process-center 插入为 sort=2，导致流程事项排在流程中心前面）
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 1 WHERE menu_key = 'process-center' AND sort_order != 1");
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 2 WHERE menu_key = 'oa-requests' AND sort_order != 2");
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 3 WHERE menu_key = 'workflow-config' AND sort_order != 3");
        // 耗材管理分组排序调整：v41 改为 sort=2（紧跟资产看板，两个业务线入口对称）
        jdbcTemplate.update("UPDATE sys_menu SET sort_order = 2 WHERE menu_key = 'consumable-ops' AND sort_order != 2");
        // 修正 oa-requests 名称（曾与 process-center 重名为"流程中心"，应为"流程事项"）
        jdbcTemplate.update("UPDATE sys_menu SET name = '流程事項' WHERE menu_key = 'oa-requests' AND name != '流程事項'");
        // 图标统一（无条件覆盖，前端 Sidebar 图标颜色由 CSS nth-child 按位置着色，顺序正确后颜色自然对齐）
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'RobotOutlined' WHERE menu_key = 'ai-assistant'");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'ShoppingFilled' WHERE menu_key = 'group-purchase'");
        // v23/v24: 物资管理菜单图标（分组 + 子菜单）
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'InboxOutlined'     WHERE menu_key = 'asset-management' AND (icon IS NULL OR icon = '')");
        // 分组图标
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'ShoppingCartOutlined' WHERE menu_key = 'eam-procurement' AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'SwapOutlined'       WHERE menu_key = 'asset-flow-ops' AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'ControlOutlined'    WHERE menu_key = 'asset-basic' AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'GoldOutlined'       WHERE menu_key = 'consumable-ops' AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'DashboardOutlined'  WHERE menu_key = 'asset-dashboard'  AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'AppstoreOutlined'  WHERE menu_key = 'asset-list'      AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'TagsOutlined'      WHERE menu_key = 'asset-category'  AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'BarcodeOutlined'   WHERE menu_key = 'asset-model'     AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'EnvironmentOutlined' WHERE menu_key = 'asset-location' AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'DatabaseOutlined' WHERE menu_key = 'param-library' AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'TagOutlined'     WHERE menu_key = 'asset-tag'    AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'ContactsOutlined' WHERE menu_key = 'asset-supplier' AND (icon IS NULL OR icon = '')");

        jdbcTemplate.update("UPDATE sys_menu SET icon = 'ImportOutlined'    WHERE menu_key = 'asset-inbound'   AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'UserAddOutlined'    WHERE menu_key = 'asset-claim'     AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'ScheduleOutlined'   WHERE menu_key = 'asset-borrow'    AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'RollbackOutlined'   WHERE menu_key = 'asset-return'    AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'SwapOutlined'      WHERE menu_key = 'asset-transfer-list' AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'TeamOutlined'      WHERE menu_key = 'asset-handover'   AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'ToolOutlined'      WHERE menu_key = 'asset-repair'    AND (icon IS NULL OR icon = '')");
                jdbcTemplate.update("UPDATE sys_menu SET icon = 'SearchOutlined'     WHERE menu_key = 'asset-loss'      AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'DollarOutlined'    WHERE menu_key = 'asset-compensation' AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'DeleteOutlined'    WHERE menu_key = 'asset-scrap'     AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'HistoryOutlined'   WHERE menu_key = 'asset-flow'      AND (icon IS NULL OR icon = '')");
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'AuditOutlined'     WHERE menu_key = 'asset-inventory' AND (icon IS NULL OR icon = '')");
        // v24c: 移除「统计报表」菜单（已与「资产看板」合并）
        jdbcTemplate.update("DELETE FROM sys_role_menu       WHERE menu_id IN (SELECT id FROM sys_menu WHERE menu_key = 'asset-report')");
        jdbcTemplate.update("DELETE FROM sys_department_menu WHERE menu_id IN (SELECT id FROM sys_menu WHERE menu_key = 'asset-report')");
        jdbcTemplate.update("UPDATE sys_menu SET deleted = 1, updated_by = 'system' WHERE menu_key = 'asset-report' AND deleted = 0");
        // v24: 清理已合并的孤立子菜单（仅 asset-add / asset-transfer，asset-claim / asset-return 为 v24 独立页面）
        jdbcTemplate.update("DELETE FROM sys_role_menu       WHERE menu_id IN (SELECT id FROM sys_menu WHERE menu_key IN ('asset-add','asset-transfer'))");
        jdbcTemplate.update("DELETE FROM sys_department_menu WHERE menu_id IN (SELECT id FROM sys_menu WHERE menu_key IN ('asset-add','asset-transfer'))");
        jdbcTemplate.update("UPDATE sys_menu SET deleted = 1, updated_by = 'system' WHERE menu_key IN ('asset-add','asset-transfer') AND deleted = 0");
        // v24b: 恢复被 v23 清理逻辑误删的 asset-claim / asset-return
        jdbcTemplate.update("UPDATE sys_menu SET deleted = 0, updated_by = 'system' WHERE menu_key IN ('asset-claim','asset-return') AND deleted = 1");

        // v35: 强制修正基础配置子菜单名称与图标（125_rename_basic_menus.sql 可能未执行或数据库被重置）
        // v41: 基础配置 → 基礎數據（Master Data），语义更准确
        jdbcTemplate.update("UPDATE sys_menu SET name = '基礎數據', icon = 'ControlOutlined' WHERE menu_key = 'asset-basic' AND deleted = 0 AND name != '基礎數據'");
        // 资产分类 → 分类库
        jdbcTemplate.update("UPDATE sys_menu SET name = '分類庫', icon = 'TagsOutlined' WHERE menu_key = 'asset-category' AND deleted = 0 AND name != '分類庫'");
        // 资产型号 → 品牌产品库
        jdbcTemplate.update("UPDATE sys_menu SET name = '品牌產品庫', icon = 'BarcodeOutlined' WHERE menu_key = 'asset-model' AND deleted = 0 AND name != '品牌產品庫'");
        // 仓库维护 → 仓库管理
        jdbcTemplate.update("UPDATE sys_menu SET name = '倉庫管理', icon = 'EnvironmentOutlined' WHERE menu_key = 'asset-location' AND deleted = 0 AND name != '倉庫管理'");
        // 参数库 → 产品参数库
        jdbcTemplate.update("UPDATE sys_menu SET name = '產品參數庫', icon = 'DatabaseOutlined' WHERE menu_key = 'param-library' AND deleted = 0 AND name != '產品參數庫'");
        // 同步英文名称
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Master Data'              WHERE menu_key = 'asset-basic'  AND (name_en IS NULL OR name_en != 'Master Data')");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Category Library'        WHERE menu_key = 'asset-category' AND (name_en IS NULL OR name_en != 'Category Library')");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Brand Product Library'    WHERE menu_key = 'asset-model'    AND (name_en IS NULL OR name_en != 'Brand Product Library')");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Warehouse Management'     WHERE menu_key = 'asset-location' AND (name_en IS NULL OR name_en != 'Warehouse Management')");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Product Parameter Library' WHERE menu_key = 'param-library'  AND (name_en IS NULL OR name_en != 'Product Parameter Library')");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Asset Tag'                WHERE menu_key = 'asset-tag'     AND (name_en IS NULL OR name_en != 'Asset Tag')");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Suppliers'                WHERE menu_key = 'asset-supplier' AND (name_en IS NULL OR name_en != 'Suppliers')");
    }

    /** 角色-菜单权限关联表: 不存在则创建, 存在则补充 actions 列, 并迁移旧 JSON 权限 */
    private void migrateRoleMenuTable() {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_role_menu'",
                Integer.class);
        if (count == null || count == 0) {
            jdbcTemplate.execute(
                    "CREATE TABLE sys_role_menu ("
                            + "role_id BIGINT NOT NULL COMMENT '角色ID', "
                            + "menu_id BIGINT NOT NULL COMMENT '菜单ID', "
                            + "actions TEXT NULL COMMENT '允许的操作 JSON数组', "
                            + "PRIMARY KEY (role_id, menu_id)"
                            + ") COMMENT='角色-菜单权限关联表'");
            log.info("已自动创建角色菜单关联表 sys_role_menu");
        } else {
            addColumnIfAbsent("sys_role_menu", "actions",
                    "ALTER TABLE sys_role_menu ADD COLUMN actions TEXT NULL COMMENT '允许的操作 JSON数组'");
        }
        // 旧 JSON 权限迁移由 migrateSchema 在菜单种子化之后统一触发, 避免为未种子菜单创建占位菜单
    }

    /** 部门-菜单权限关联表: 不存在则创建, 并迁移旧 JSON 权限 */
    private void migrateDepartmentMenuTable() {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_department_menu'",
                Integer.class);
        if (count == null || count == 0) {
            jdbcTemplate.execute(
                    "CREATE TABLE sys_department_menu ("
                            + "dept_id BIGINT NOT NULL COMMENT '部门ID', "
                            + "menu_id BIGINT NOT NULL COMMENT '菜单ID', "
                            + "actions TEXT NULL COMMENT '允许的操作 JSON数组', "
                            + "PRIMARY KEY (dept_id, menu_id)"
                            + ") COMMENT='部门-菜单权限关联表'");
            log.info("已自动创建部门菜单关联表 sys_department_menu");
        }
        // 旧 JSON 权限迁移由 migrateSchema 在菜单种子化之后统一触发, 避免为未种子菜单创建占位菜单
    }

    /** 数据授权表: 不存在则创建 */
    private void createDataAuthorizationTable() {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_data_authorization'",
                Integer.class);
        if (count != null && count > 0) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE sys_data_authorization ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "target_type VARCHAR(20) NOT NULL COMMENT '授权对象类型: role / department', "
                        + "target_id BIGINT NOT NULL COMMENT '角色ID 或 部门ID', "
                        + "group_code VARCHAR(50) NOT NULL COMMENT '授权商家集团编码', "
                        + "status TINYINT DEFAULT 1 COMMENT '1=启用 0=停用', "
                        + "created_by VARCHAR(64) NULL COMMENT '创建人', "
                        + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', "
                        + "deleted TINYINT DEFAULT 0 COMMENT '逻辑删除', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "UNIQUE KEY uk_target_group (target_type, target_id, group_code)"
                        + ") COMMENT='数据授权表：角色/部门 → 可见商家范围'");
        log.info("已自动创建数据授权表 sys_data_authorization");
    }

    /**
     * 392: 门店粒度数据授权表：不存在则创建（角色/部门 → 可见门店）。
     * <p>口径：门店授权非空 → 只认门店（收窄）；为空 → 回退到已授权集团下的全部门店。
     */
    private void createDataAuthorizationStoreTable() {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_data_authorization_store'",
                Integer.class);
        if (count != null && count > 0) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE sys_data_authorization_store ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "target_type VARCHAR(20) NOT NULL COMMENT '授权对象类型: role / department', "
                        + "target_id BIGINT NOT NULL COMMENT '角色ID 或 部门ID', "
                        + "store_code VARCHAR(32) NOT NULL COMMENT '授权门店编码 (biz_store.store_code)', "
                        + "status TINYINT DEFAULT 1 COMMENT '1=启用 0=停用', "
                        + "created_by VARCHAR(64) NULL COMMENT '创建人', "
                        + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', "
                        + "deleted TINYINT DEFAULT 0 COMMENT '逻辑删除', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "UNIQUE KEY uk_target_store (target_type, target_id, store_code)"
                        + ") COMMENT='数据授权表：角色/部门 → 可见门店范围'");
        log.info("已创建门店数据授权表 sys_data_authorization_store");
    }

    private void verifyDataAuthorizationStoreTable() {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_data_authorization_store'",
                Integer.class);
        if (count == null || count == 0) {
            throw new IllegalStateException("门店数据授权表 sys_data_authorization_store 未就绪");
        }
    }

    /** 将 sys_role.permissions 旧 JSON 迁移到 sys_role_menu (按角色幂等) */
    private void migrateRolePermissions() {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, permissions FROM sys_role "
                        + "WHERE permissions IS NOT NULL AND permissions != '' AND permissions != '[]' "
                        + "AND id NOT IN (SELECT DISTINCT role_id FROM sys_role_menu)");
        if (rows.isEmpty()) {
            return;
        }
        for (Map<String, Object> row : rows) {
            Long roleId = ((Number) row.get("id")).longValue();
            List<MenuPermissionDTO> perms = JsonUtils.parsePermissions((String) row.get("permissions"));
            for (MenuPermissionDTO perm : perms) {
                Long menuId = resolveMenuId(perm.getMenuKey());
                if (menuId == null) {
                    continue;
                }
                jdbcTemplate.update(
                        "INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions) VALUES (?, ?, ?)",
                        roleId, menuId, JsonUtils.toJson(perm.getActions()));
            }
        }
        log.info("已迁移 {} 个角色的旧版权限到 sys_role_menu", rows.size());
    }

    /** 将 sys_department.permissions 旧 JSON 迁移到 sys_department_menu (按部门幂等) */
    private void migrateDepartmentPermissions() {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, permissions FROM sys_department "
                        + "WHERE permissions IS NOT NULL AND permissions != '' AND permissions != '[]' "
                        + "AND id NOT IN (SELECT DISTINCT dept_id FROM sys_department_menu)");
        if (rows.isEmpty()) {
            return;
        }
        for (Map<String, Object> row : rows) {
            Long deptId = ((Number) row.get("id")).longValue();
            List<MenuPermissionDTO> perms = JsonUtils.parsePermissions((String) row.get("permissions"));
            for (MenuPermissionDTO perm : perms) {
                Long menuId = resolveMenuId(perm.getMenuKey());
                if (menuId == null) {
                    continue;
                }
                jdbcTemplate.update(
                        "INSERT IGNORE INTO sys_department_menu (dept_id, menu_id, actions) VALUES (?, ?, ?)",
                        deptId, menuId, JsonUtils.toJson(perm.getActions()));
            }
        }
        log.info("已迁移 {} 个部门的旧版权限到 sys_department_menu", rows.size());
    }

    /** 根据 menuKey 获取菜单ID, 不存在时自动创建占位菜单 */
    private Long resolveMenuId(String menuKey) {
        if (!StringUtils.hasText(menuKey)) {
            return null;
        }
        String key = menuKey.trim();
        List<Long> ids = jdbcTemplate.queryForList(
                "SELECT id FROM sys_menu WHERE menu_key = ? AND deleted = 0 LIMIT 1",
                Long.class, key);
        if (!ids.isEmpty()) {
            return ids.get(0);
        }
        jdbcTemplate.update(
                "INSERT INTO sys_menu (parent_id, menu_key, name, type, status, deleted, sort_order) "
                        + "VALUES (NULL, ?, ?, 2, 1, 0, 0)",
                key, key);
        Long menuId = jdbcTemplate.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
        log.info("已为权限菜单标识 [{}] 自动创建占位菜单 (id={})", key, menuId);
        return menuId;
    }

    /** 种子系统菜单：确保前端定义的所有菜单在 sys_menu 中存在 (幂等) */
    private void seedSystemMenus() {
        // v26: 采购申请/采购订单菜单已迁移至 OA 中心，清理物资管理下的采购菜单
        log.info("开始清理采购申请/采购订单菜单...");
        jdbcTemplate.update("DELETE FROM sys_role_menu       WHERE menu_id IN (SELECT id FROM sys_menu WHERE menu_key IN ('purchase-request','purchase-order'))");
        jdbcTemplate.update("DELETE FROM sys_department_menu WHERE menu_id IN (SELECT id FROM sys_menu WHERE menu_key IN ('purchase-request','purchase-order'))");
        jdbcTemplate.update("UPDATE sys_menu SET deleted = 1, updated_by = 'system' WHERE menu_key IN ('purchase-request','purchase-order') AND deleted = 0");

        // 清理 merchant-order-manage 占位菜单（前端 keyToPath 有定义但种子数据遗漏，
        // resolveMenuId 会自动创建 parent_id=NULL 的占位记录，导致菜单树出现孤儿节点）
        log.info("开始清理 merchant-order-manage 占位菜单...");
        jdbcTemplate.update("DELETE FROM sys_role_menu WHERE menu_id IN (SELECT id FROM sys_menu WHERE menu_key = 'merchant-order-manage')");
        jdbcTemplate.update("DELETE FROM sys_department_menu WHERE menu_id IN (SELECT id FROM sys_menu WHERE menu_key = 'merchant-order-manage')");
        jdbcTemplate.update("DELETE FROM sys_menu WHERE menu_key = 'merchant-order-manage'");

        // AI 菜单沿用下方按 key 更新的逻辑，保留 ID、系统归属及角色/部门授权。
        // 全量删除重建会丢失归属，且门户的一次性迁移不会再为新 ID 回填。

        // key -> [name, parentKey|null, sort]
        // v45: 不再种子化「拆分系统前的一级包装目录」（merchant_group / search / finance /
        //      ai-assistant / hr / asset-management / oa-center / permission / system-config /
        //      i18n-center / promotion_tool / seller-center）。系统视图已按 sys_menu.system_code
        //      裁剪，这层壳没有任何运行时职责，只会让「菜单配置」出现进入系统后根本不展示的
        //      幽灵一级目录。它们的子菜单直接提升为一级，存量库由 retireSystemWrapperDirectories() 清理。
        Map<String, String[]> menus = new LinkedHashMap<>();
        // ── 顶级菜单 ──
        menus.put("home",                new String[]{"首頁",            null,  "1"});
        menus.put("merchant_promotion",  new String[]{"商家推廣工具",      null,  "3"});
        menus.put("group-purchase",      new String[]{MENU_GROUP_PURCHASE_NAME, null, "8"});
        // v44: 組織管理提升为独立一级菜单（集团组织架构域），后续可扩组织架构/编制
        menus.put("org-center",          new String[]{"組織管理",          null,  "10"});
        // v45: 員工自助独立一级域（员工本人视角，与人事管理员视角的 hr 域分开授权）
        menus.put("ess-center",          new String[]{"員工自助",          null,  "11"});
        // ── 商戶集團管理（商家中台）：父级目录 + 8 个子菜单，结构与顺序照搬源系统 ──
        // 商家中台三分组：集团 / 门店 / 员工（用户确认的最终结构）。
        // 「外賣到家」「團購到店」两个按业务看门店的菜单已下线：門店列表自带业务类型筛选。
        menus.put("merchant-group-root",       new String[]{"集團管理",       null,                  "1"});
        menus.put("merchant-group-list",       new String[]{"集團列表",       "merchant-group-root", "1"});
        menus.put("contract-list",             new String[]{"合同管理",       "merchant-group-root", "2"});
        menus.put("brand-list",                new String[]{"品牌庫",         "merchant-group-root", "3"});
        menus.put("store-list",                new String[]{"門店管理",       null,                  "2"});
        menus.put("store-info-list",           new String[]{"門店列表",       "store-list",          "1"});
        menus.put("merchant-settle-list",      new String[]{"商家入駐",       "store-list",          "2"});
        menus.put("merchant-unsettled-list",   new String[]{"未入駐商家",     "store-list",          "3"});
        menus.put("merchant-feedback-list",    new String[]{"商家意見",       "store-list",          "4"});
        menus.put("merchant-staff-root",       new String[]{"員工管理",       null,                  "3"});
        menus.put("merchant-employee-account", new String[]{"員工賬號管理",   "merchant-staff-root", "1"});
        // ── 外賣到家系統（批次2）：門店 / 商品 / 訂單三段（2026-12-14 恢复层级，用户要求）──
        menus.put("delivery-store-mgmt", new String[]{"門店管理", null, "1"});
        menus.put("delivery-store-list", new String[]{"門店列表", "delivery-store-mgmt", "1"});
        menus.put("delivery-store-category", new String[]{"門店營業品類", "delivery-store-mgmt", "2"});
        menus.put("delivery-product-mgmt", new String[]{"商品管理", null, "2"});
        menus.put("delivery-product-list", new String[]{"商品列表", "delivery-product-mgmt", "1"});
        menus.put("delivery-product-category", new String[]{"商品平台分類", "delivery-product-mgmt", "2"});
        menus.put("delivery-product-tag", new String[]{"商品標籤", "delivery-product-mgmt", "3"});
        menus.put("delivery-product-param", new String[]{"商品參數", "delivery-product-mgmt", "4"});
        menus.put("delivery-order-center", new String[]{"訂單中心", null, "3"});
        menus.put("delivery-order-list", new String[]{"訂單列表", "delivery-order-center", "1"});
        menus.put("delivery-refund-order", new String[]{"退款訂單", "delivery-order-center", "2"});
        menus.put("delivery-refund-reason", new String[]{"退款理由", "delivery-order-center", "3"});
        // ── 團購到店系統（批次3）：門店 / 商品 / 訂單三段（2026-12-14 恢复层级，用户要求）──
        menus.put("groupbuy-store-mgmt", new String[]{"門店管理", null, "1"});
        menus.put("groupbuy-store-list", new String[]{"團購門店列表", "groupbuy-store-mgmt", "1"});
        menus.put("groupbuy-store-category", new String[]{"門店分類", "groupbuy-store-mgmt", "2"});
        menus.put("groupbuy-store-district", new String[]{"自定義商圈", "groupbuy-store-mgmt", "3"});
        menus.put("groupbuy-store-facility", new String[]{"門店服務設施", "groupbuy-store-mgmt", "4"});
        menus.put("groupbuy-product-mgmt", new String[]{"商品管理", null, "2"});
        menus.put("groupbuy-product-list", new String[]{"商品列表", "groupbuy-product-mgmt", "1"});
        menus.put("groupbuy-product-category", new String[]{"商品分類", "groupbuy-product-mgmt", "2"});
        menus.put("groupbuy-points-template", new String[]{"積分抵扣模板", "groupbuy-product-mgmt", "3"});
        menus.put("groupbuy-product-tag", new String[]{"商品標籤", "groupbuy-product-mgmt", "4"});
        menus.put("groupbuy-order-center", new String[]{"訂單中心", null, "3"});
        menus.put("groupbuy-order-list", new String[]{"團購訂單", "groupbuy-order-center", "1"});
        menus.put("groupbuy-verification", new String[]{"核銷碼管理", "groupbuy-order-center", "2"});
        menus.put("groupbuy-appointment", new String[]{"預約單管理", "groupbuy-order-center", "3"});
        menus.put("groupbuy-refund-reason", new String[]{"退款原因", "groupbuy-order-center", "4"});
        menus.put("groupbuy-review", new String[]{"訂單評價管理", "groupbuy-order-center", "5"});
        menus.put("groupbuy-review-keyword", new String[]{"評價高頻詞", "groupbuy-order-center", "6"});
        // ── 超市百貨（批次4）：門店 / 商品 / 訂單三段（2026-12-14 恢复层级，用户要求）──
        menus.put("supermarket-store-mgmt", new String[]{"門店管理", null, "1"});
        menus.put("supermarket-store-list", new String[]{"超市門店列表", "supermarket-store-mgmt", "1"});
        menus.put("supermarket-store-category", new String[]{"經營品類", "supermarket-store-mgmt", "2"});
        menus.put("supermarket-product-mgmt", new String[]{"商品管理", null, "2"});
        menus.put("supermarket-product-category", new String[]{"商品分類", "supermarket-product-mgmt", "1"});
        menus.put("supermarket-product-list", new String[]{"商品列表", "supermarket-product-mgmt", "2"});
        menus.put("supermarket-order-center", new String[]{"訂單中心", null, "3"});
        menus.put("supermarket-order-list", new String[]{"訂單列表", "supermarket-order-center", "1"});
        menus.put("supermarket-refund-order", new String[]{"退款訂單", "supermarket-order-center", "2"});
        // ── 商家推广工具 ──
        menus.put("promotion-dashboard", new String[]{"數據看板",         "merchant_promotion", "1"});
        menus.put("promotion-algorithm", new String[]{"算法庫",           "merchant_promotion", "2"});
        menus.put("promotion-slot-config", new String[]{"瀑布流策略",     "merchant_promotion", "3"});
        menus.put("promotion-waterfall", new String[]{"銷售定價",         "merchant_promotion", "4"});
        menus.put("gift-manage",         new String[]{"贈送管理",         "merchant_promotion", "5"});
        // 种子保留历史默认名「廣告銷售」：定版名「廣告投放」由 ads:ad-sales-menu-rename-v1/v2 逐层收敛
        // （菜单名真值在 DB）。直接改这里会让 v1 的「仅接管旧默认名」守卫匹不到行、跳过 sys_translation 同步。
        menus.put("ad-sales",            new String[]{"廣告銷售",         "merchant_promotion", "6"});
        menus.put("promotion-word-library", new String[]{MENU_ALGO_WORD_LIBRARY_NAME, "merchant_promotion", "7"});
        // v28: merchant-order-manage（订单管理）已移除——所有订单入口统一至广告类型卡片上的「查看订单」按钮
        // ── 商家推广工具 > 流量沙盘 ──
        menus.put("traffic-sandbox",          new String[]{"實驗沙盤",     "merchant_promotion", "8"});
        menus.put("merchant-score-insight",   new String[]{"商家權重分",     "traffic-sandbox",    "1"});
        menus.put("waterfall-simulation",     new String[]{"瀑布流推演",   "traffic-sandbox",    "2"});
        menus.put("algorithm-simulation",     new String[]{"算法推演",     "traffic-sandbox",    "3"});
        menus.put("merchant-promotion-diagnose", new String[]{"商家推廣診斷", "traffic-sandbox", "4"});
        // ── 商家推广工具 > 赠送管理 ──
        menus.put("gift-detail",         new String[]{"推廣贈送",         "gift-manage",        "1"});
        menus.put("gift-consume-detail", new String[]{"消費明細",         "gift-manage",        "2"});
        menus.put("gift-exclusive",      new String[]{"專屬贈送",         "gift-manage",        "3"});
        // ── 商家工作台：店鋪隨心推父目錄 + 門店推廣／推廣金明細／贈送明細三個二級頁面（v50）──
        menus.put("promotion-sales-group", new String[]{"店鋪隨心推",     null,                     "1"});
        menus.put("promotion-sales-config", new String[]{"門店推廣",     "promotion-sales-group", "1"});
        menus.put("promotion-sales-insights", new String[]{"推廣金明細", "promotion-sales-group", "2"});
        menus.put("promotion-sales-gift", new String[]{"贈送明細",     "promotion-sales-group", "3"});
        menus.put("promotion-report-group", new String[]{"報表分析",     null,                     "2"});
        menus.put("promotion-report-overview", new String[]{"數據概覽",  "promotion-report-group", "1"});
        menus.put("promotion-report-order", new String[]{"訂單效果報表", "promotion-report-group", "2"});
        menus.put("promotion-report-compare", new String[]{"推薦類型對比", "promotion-report-group", "3"});
        // ── 搜索運營系統（原 search 壳已退役）──
        menus.put("search-config-new",   new String[]{"搜索配置",         null,             "1"});
        menus.put("global-config",       new String[]{"全局配置",         "search-config-new",  "1"});
        menus.put("channel-strategy",    new String[]{"維度策略",         "search-config-new",  "2"});
        // 配置发布：搜索运营系统重构方案 §18.4，后端配置变更的版本/审核/回退能力（原仅能经落地页进入）。
        menus.put("config-release",      new String[]{"配置發佈",         "search-config-new",  "3"});
        menus.put("search-guide",        new String[]{"搜索引導",         null,             "2"});
        menus.put("hint-config",         new String[]{"底紋配置",         "search-guide",       "1"});
        menus.put("hot-search-config",   new String[]{"熱搜配置",         "search-guide",       "2"});
        menus.put("search-weight-config", new String[]{"權重干預",       "search-guide",       "3"});
        menus.put("search-library",      new String[]{"搜索詞庫",         null,             "3"});
        menus.put("word-segmentation",   new String[]{"分詞詞庫",         "search-library",     "1"});
        menus.put("synonym-config",      new String[]{"同義詞庫",         "search-library",     "2"});
        menus.put("hot-search-library",  new String[]{"熱搜詞庫",         "search-library",     "3"});
        menus.put("stop-words",          new String[]{"停用詞庫",         "search-library",     "4"});
        menus.put("search-verify-group", new String[]{"效果校驗",         null,             "4"});
        menus.put("search-verify",       new String[]{"搜索校驗",         "search-verify-group", "1"});
        menus.put("hint-verify",         new String[]{"底紋校驗",         "search-verify-group", "2"});
        menus.put("hot-search-verify",   new String[]{"熱搜校驗",         "search-verify-group", "3"});
        menus.put("report",              new String[]{"報表統計",          null,             "5"});
        menus.put("hint-report",         new String[]{"底紋報表",         "report",             "1"});
        menus.put("hot-search-report",   new String[]{"熱搜報表",         "report",             "2"});
        // ── 財務系統（原 finance 壳已退役）──
        menus.put("promotion",           new String[]{"推廣金管理",       null,            "1"});
        menus.put("account-balance",     new String[]{"賬戶餘額",         "promotion",          "1"});
        menus.put("consume-risk",        new String[]{"消費風控",         "promotion",          "4"});
        menus.put("batch-query",         new String[]{"批次查詢",         "promotion",          "2"});
        menus.put("detail-query",        new String[]{"明細查詢",         "promotion",          "3"});
        menus.put("merchant-reconcile",  new String[]{"商戶通對賬",       null,            "2"});
        menus.put("writeoff-reconcile",  new String[]{"充消對賬",         "merchant-reconcile", "1"});
        menus.put("debt-reconcile",      new String[]{"欠款對賬",         "merchant-reconcile", "2"});
        menus.put("approval",            new String[]{"審批管理",          null,            "3"});
        menus.put("approval-center",     new String[]{"審批中心",         "approval",           "1"});
        // ── 人工智能管理系統（原 ai-assistant 壳已退役，二级菜单提升为一级）──
        menus.put("ai-models",            new String[]{"模型管理",      null,    "1"});
        menus.put("ai-model-provider",    new String[]{"模型供應商",    "ai-models",       "1"});
        menus.put("ai-model-list",        new String[]{"模型接入",      "ai-models",       "2"});
        // AI 授权与配额：模型授权管理 / 配额管理 升级二级菜单（直挂智能中心）
        menus.put("ai-auth-manage",       new String[]{"模型授权管理", null,    "2"});
        menus.put("ai-dept-model-auth",   new String[]{"部门模型权控",       "ai-auth-manage",    "1"});
        menus.put("ai-emp-model-auth",    new String[]{"员工模型权控",       "ai-auth-manage",    "2"});
        menus.put("ai-quota-manage",      new String[]{"配额管理",           null,    "3"});
        menus.put("ai-dept-quota",        new String[]{"部门额度",           "ai-quota-manage",   "1"});
        menus.put("ai-emp-quota",         new String[]{"员工额度",           "ai-quota-manage",   "2"});
        menus.put("ai-operation-auth",   new String[]{"AI 操作授權",     null,       "5"});
        menus.put("ai-energy-billing",   new String[]{"能耗與賬單",     null,       "6"});
        menus.put("ai_usage_stats",      new String[]{"能耗統計",       "ai-energy-billing",  "1"});
        menus.put("ai_energy_detail",    new String[]{"能耗明細",       "ai-energy-billing",  "2"});
        menus.put("ai-mcp-service",      new String[]{"MCP 服務",       null,       "7"});
        menus.put("ai-emp-permission",   new String[]{"員工AI權額管理",     null,       "4"});
        // 与 102_ai_access_request_menu.sql 同源：并入主种子，防止 '%ai%' 清理后独立初始化器不重跑导致菜单丢失
        menus.put("ai-access-request",   new String[]{"AI 使用申請",    null,      "10"});
        menus.put("ai-conversation-audit", new String[]{"对话审计",     null,       "8"});
        // ── 到店业务(团购) ──
        menus.put("group-purchase-dashboard", new String[]{"秒殺數據總覽",     "group-purchase",      "1"});
        menus.put("flash-sale-stats",   new String[]{"秒殺商品統計",     "group-purchase",      "3"});
        menus.put("flash-sale-price",   new String[]{"澳覓秒殺價",       "group-purchase",      "4"});
        // ── 集团人事 ──
        // v42: 字典維護/合同台賬 从员工管理页按钮拆分为 hr 分组下的独立菜单（可独立授权）
        // v43: 入转调离四菜单（入職/轉正/調動/離職）紧跟员工管理，存量菜单后移
        // v44: 入转调离四菜单收入「入轉調離」分组，其余按「員工檔案/基礎配置」归类，
        //      避免 hr 下 10 个二级菜单平铺（存量库迁移见 migrateHrMenuGroupsV44）
        //      組織/職位 属组织与职务主数据，与字典/合同一样归入「基礎配置」，員工檔案只留员工个人记录
        menus.put("hr-profile",          new String[]{"員工檔案",         null,                 "1"});
        menus.put("hr-lifecycle",        new String[]{"入轉調離",         null,                 "2"});
        menus.put("hr-config",           new String[]{"基礎配置",         null,                 "3"});
        menus.put("employee-management", new String[]{"員工管理",         "hr-profile",         "1"});
        menus.put("login-log",           new String[]{"員工動態",         "hr-profile",         "2"});
        // v45: 假期域两菜单（请假单 + 额度台账）
        menus.put("hr-leave",            new String[]{"請假管理",         "hr-profile",         "3"});
        menus.put("hr-leave-quota",      new String[]{"假期額度",         "hr-profile",         "4"});
        menus.put("hr-onboarding",       new String[]{"入職管理",         "hr-lifecycle",       "1"});
        menus.put("hr-regularization",   new String[]{"轉正管理",         "hr-lifecycle",       "2"});
        menus.put("hr-transfer",         new String[]{"調動管理",         "hr-lifecycle",       "3"});
        menus.put("hr-dimission",        new String[]{"離職管理",         "hr-lifecycle",       "4"});
        menus.put("position-management", new String[]{"職位管理",         "hr-config",          "1"});
        menus.put("hr-dict",             new String[]{"字典維護",         "hr-config",          "2"});
        menus.put("contract-ledger",     new String[]{"合同台賬",         "hr-config",          "3"});
        // 證明開具人事台账（挂 員工檔案，与请假/额度同级）
        menus.put("hr-certificate",      new String[]{"證明開具",         "hr-profile",         "5"});
        // ── 組織管理（一级，v44）──
        menus.put("org-structure",       new String[]{"部門架構",         "org-center",         "1"});
        // ── 員工自助（一级，v45）──
        menus.put("ess-leave",           new String[]{"我的假期",         "ess-center",         "1"});
        menus.put("ess-requests",        new String[]{"我的申請單據",      "ess-center",         "2"});
        menus.put("ess-profile",         new String[]{"我的檔案",         "ess-center",         "3"});
        menus.put("ess-certificate",     new String[]{"證明開具",         "ess-center",         "4"});
        // ── 物資管理系統（原 asset-management 壳已退役，分组直接一级）──
        menus.put("asset-dashboard",    new String[]{"資產看板",         null,   "1"});
        // 二级分组
        menus.put("consumable-ops",    new String[]{"耗材管理",         null,   "2"});
        menus.put("asset-flow-ops",    new String[]{"資產運營",         null,   "3"});
        menus.put("eam-procurement",   new String[]{"採購與供應",       null,   "4"});
        menus.put("asset-basic",       new String[]{"基礎數據",         null,   "6"});
        // 三级菜单 → 采购与供应
        menus.put("purchase-order",     new String[]{"採購執行",         "eam-procurement",    "1"});
        menus.put("asset-inbound",      new String[]{"驗收入庫",         "eam-procurement",    "2"});
        menus.put("asset-supplier",     new String[]{"供應商管理",       "eam-procurement",    "3"});
        // 三级菜单 → 资产运营（合并原「維護與處置」）
        menus.put("asset-list",         new String[]{"資產台賬",         "asset-flow-ops",     "1"});
        menus.put("asset-claim",        new String[]{"領用資產",         "asset-flow-ops",     "2"});
        menus.put("asset-borrow",       new String[]{"借用資產",         "asset-flow-ops",     "3"});
        menus.put("asset-return",       new String[]{"歸還資產",         "asset-flow-ops",     "4"});
        menus.put("asset-transfer-list",new String[]{"調撥資產",         "asset-flow-ops",     "5"});
        menus.put("asset-handover",     new String[]{"交接資產",         "asset-flow-ops",     "6"});
        menus.put("asset-repair",       new String[]{"維修管理",         "asset-flow-ops",     "7"});
        menus.put("asset-loss",        new String[]{"遺失資產",         "asset-flow-ops",     "8"});
        menus.put("asset-compensation", new String[]{"損壞賠付",         "asset-flow-ops",     "9"});
        menus.put("asset-scrap",        new String[]{"報廢資產",         "asset-flow-ops",     "10"});
        menus.put("asset-inventory",    new String[]{"盤點資產",         "asset-flow-ops",     "11"});
        menus.put("asset-flow",         new String[]{"變更歷史",         "asset-flow-ops",     "12"});
        // 三级菜单 → 基础数据
        menus.put("asset-category",     new String[]{"分類庫",           "asset-basic",        "1"});
        menus.put("asset-model",        new String[]{"品牌產品庫",       "asset-basic",        "2"});
        menus.put("asset-location",     new String[]{"倉庫管理",         "asset-basic",        "3"});
        menus.put("param-library",      new String[]{"產品參數庫",       "asset-basic",        "4"});
        menus.put("asset-tag",          new String[]{"資產標籤",         "asset-basic",        "5"});
        // ── 流程審批系統（原 oa-center 壳已退役）──
        menus.put("process-center",     new String[]{"流程中心",         null,         "1"});
        menus.put("oa-requests",        new String[]{"流程事項",         null,         "2"});
        menus.put("workflow-config",     new String[]{"流程配置",         null,         "3"});
        // ── 權限中心（原 permission 壳已退役）──
        menus.put("authorization-center", new String[]{"授權中心",       null,         "0"});
        menus.put("role-management",     new String[]{"角色管理",         null,         "1"});
        menus.put("function-permission", new String[]{"功能授權",         null,         "2"});
        menus.put("data-permission",     new String[]{"數據授權",         null,         "3"});
        // 集團權限(運營主管)：集团侧角色授权面，归权限管理系统（门店登录主要操作商家经营系统菜单）
        menus.put("merchant-role-list",  new String[]{"商家權限配置", null,       "5"});
        // 商家权限配置下挂两个页面（批次6 第二步拆锚点）；平台侧同名菜单不加前缀，靠这里区分受众
        menus.put("merchant-auth-center", new String[]{"商家授權中心", "merchant-role-list", "1"});
        menus.put("merchant-role-manage", new String[]{"商家角色管理", "merchant-role-list", "2"});
        menus.put("merchant-data-auth",  new String[]{"商家數據授權", "merchant-role-list", "3"});
        // ── 平台配置 / 權限中心（原 system-config 壳已退役；菜單配置属 iam 治理面）──
        menus.put("menu-config",         new String[]{"菜單配置",         null,      "6"});
        menus.put("translation-manage",  new String[]{"翻譯工作台",         null,        "1"});
        // ── 翻譯中心（原 i18n-center 壳已退役）──
        menus.put("i18n-language",       new String[]{"語言管理",           null,        "2"});
        menus.put("i18n-import-export",  new String[]{"導入導出",           null,        "3"});
        menus.put("i18n-mt-engine",      new String[]{"機翻引擎",           null,        "4"});
        menus.put("i18n-dashboard",      new String[]{"翻譯統計",           null,        "5"});
        // v44: 規則配置拆分为「規則中心」目录 + 5 個版塊子菜單（可分角色獨立維護）；舊 rule-config 保留為「規則總覽」
        menus.put("rule-config",         new String[]{"規則總覽",         null,      "2"});
        menus.put("rule-center",         new String[]{"規則中心",           null,      "3"});
        // 同上：定版名「廣告投放規則」走 core:rule-ad-sales-menu-rename-v1，种子保留旧默认名以保住改名守卫。
        menus.put("rule-ad-sales",       new String[]{"廣告銷售規則",     "rule-center",        "1"});
        menus.put("rule-gift",           new String[]{"贈送管理規則",     "rule-center",        "2"});
        menus.put("rule-security",       new String[]{"系統安全規則",     "rule-center",        "3"});
        menus.put("rule-algorithm",      new String[]{"算法配置規則",     "rule-center",        "4"});
        menus.put("rule-seq",            new String[]{"編號生成規則",     "rule-center",        "5"});
        // 時段配置：餐段時段的全系統公共口徑（規則中心獨立版塊），與前端 DEFAULT_RULE_GROUPS.meal_slot 對齊
        menus.put("rule-meal-slot",      new String[]{"時段配置",         "rule-center",        "6"});
        menus.put("billing-territory-config", new String[]{"國家/地區與幣種配置", null, "6"});
        menus.put("version-history",    new String[]{"版本管理",         null,      "4"});
        menus.put("notification-config", new String[]{"通知渠道配置",     null,      "5"});

        // 商家工作台拆分后购买入口与报表归 seller 系统，顶级菜单归属由
        // SystemPortalSchemaInitializer#backfillTopLevelMenuSystem 的静态映射统一维护。

        int created = 0;
        int updated = 0;
        // 菜单类型按「种子结构里是否被子菜单引用」推导：退役包装目录后，一级菜单既可能是
        // 真页面（如 集團管理/門店管理，type=2 可直达），也可能是分组目录（如 搜索配置，type=1）。
        // 沿用旧的「顶级一律 type=1」会把可直达页面降级成目录，
        // 导致 pickFirstEntryPath / 系统首页取不到入口路径。
        Set<String> directoryKeys = menus.values().stream()
                .map(definition -> definition[1])
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        for (Map.Entry<String, String[]> entry : menus.entrySet()) {
            String menuKey = entry.getKey();
            String name = entry.getValue()[0];
            String parentKey = entry.getValue()[1];
            int sort = Integer.parseInt(entry.getValue()[2]);

            Long existing = queryMenuIdByKey(menuKey);

            // 计算正确的 parentId
            Long parentId = null;
            if (parentKey != null) {
                parentId = queryMenuIdByKey(parentKey);
                if (parentId == null) {
                    log.warn("种子菜单 [{}]: 父菜单 [{}] 不存在, 跳过", menuKey, parentKey);
                    continue;
                }
            }

            if (existing != null) {
                // 对已存在的菜单：
                // 1. 名称仅在确为占位（空/null/等于 menu_key/menu_ 前缀）时才修正，
                //    用户通过「菜单配置」自定义的名称永远不会被种子覆盖
                // 2. parent_id 始终与种子结构保持一致——parent_id 是层级结构数据，
                //    不属于用户自定义范畴；前端编辑 bug 或数据库重置可能导致层级错乱，
                //    种子启动时必须修正
                // 3. sort_order 不覆盖——用户可能在菜单配置中调整过排序
                Map<String, Object> row = jdbcTemplate.queryForList(
                        "SELECT name, parent_id FROM sys_menu WHERE id = ?", existing)
                        .stream().findFirst().orElse(null);
                if (row != null) {
                    String curName = (String) row.get("name");
                    Number curParentRaw = (Number) row.get("parent_id");
                    Long curParentId = curParentRaw != null ? curParentRaw.longValue() : null;
                    // 判断当前名称是否为占位数据（由 resolveMenuId 自动创建）
                    boolean nameIsPlaceholder = curName == null || curName.isEmpty()
                            || curName.equals(menuKey)
                            || curName.startsWith("menu_");
                    boolean needsNameFix = nameIsPlaceholder && !name.equals(curName);
                    // parent_id 是结构数据，始终与种子保持一致
                    boolean needsParentFix = !java.util.Objects.equals(curParentId, parentId);
                    if (needsNameFix || needsParentFix) {
                        String finalName = needsNameFix ? name : curName;
                        jdbcTemplate.update(
                                "UPDATE sys_menu SET name = ?, parent_id = ? WHERE id = ?",
                                finalName, parentId, existing);
                        updated++;
                    }
                }
                continue;
            }

            // 清理同 menu_key 的软删除残留记录，避免唯一键 uk_menu_key 冲突
            jdbcTemplate.update("DELETE FROM sys_menu WHERE menu_key = ? AND deleted = 1", menuKey);

            int type = directoryKeys.contains(menuKey) ? 1 : 2;
            if (parentId != null) {
                jdbcTemplate.update(
                        "INSERT INTO sys_menu (parent_id, menu_key, name, type, sort_order, status, deleted) "
                                + "VALUES (?, ?, ?, ?, ?, 1, 0)",
                        parentId, menuKey, name, type, sort);
            } else {
                jdbcTemplate.update(
                        "INSERT INTO sys_menu (parent_id, menu_key, name, type, sort_order, status, deleted) "
                                + "VALUES (NULL, ?, ?, ?, ?, 1, 0)",
                        menuKey, name, type, sort);
            }
            created++;
        }
        if (created > 0) {
            log.info("已种子化 {} 个系统菜单到 sys_menu", created);
        }
        // v39: 强制修正 translation-manage 菜单名（原「多語言配置」→「翻譯工作台」，因种子不覆盖非占位名称）
        jdbcTemplate.update("UPDATE sys_menu SET name = '翻譯工作台' WHERE menu_key = 'translation-manage' AND deleted = 0 AND name = '多語言配置'");
        // 确保 admin 角色持有全部种子菜单权限（幂等）；并回填历史授权中缺失的 actions——
        // actions 为空会导致「功能角色登录（非 sys_user.role=admin）」的用户 hasMenuPermission 判定失败，菜单不可见/不可进
        ensureAdminMenuGrants(menus);
        if (updated > 0) {
            log.info("已修正 {} 个系统菜单的占位名称/层级", updated);
        }

        // v44: 规则配置拆分的存量授权复制/系统归属/重命名（幂等, 仅在 V_MENU_SEED 版本递增时随种子重跑）
        splitRuleConfigMenus();
        splitStoreMenus();
    }

    /**
     * 商家中台 · 商戶集團管理域：按源系统结构收敛为「父级目录 + 8 个子菜单」（幂等）。
     * <p>存量库的 {@code V_MENU_SEED} 已记账、seedSystemMenus 不会重跑，故挂独立版本键一次性收敛；
     * 新库由 seedSystemMenus 的 menus.put 直接写入，两条路径收敛到同一状态。
     * <p>本迁移显式写入名称、层级、排序与图标（含「集團管理」→「集團列表」、「品牌庫」→「集團門店品牌庫管理」，
     * 以及集團列表图标改 ClusterOutlined 以消除与門店管理的同系统重名），
     * 因此会覆盖「菜單配置」页对这 9 个菜单做过的自定义。
     */
    private void restructureMerchantGroupMenus() {
        Long rootId = queryMenuIdByKey("merchant-group-root");
        if (rootId == null) {
            jdbcTemplate.update("DELETE FROM sys_menu WHERE menu_key = 'merchant-group-root' AND deleted = 1");
            jdbcTemplate.update(
                    "INSERT INTO sys_menu (parent_id, menu_key, name, icon, type, sort_order, status, deleted, system_code) "
                            + "VALUES (NULL, 'merchant-group-root', '商戶集團管理', 'ApartmentOutlined', 1, 1, 1, 0, 'merchant')");
            rootId = queryMenuIdByKey("merchant-group-root");
        } else {
            jdbcTemplate.update(
                    "UPDATE sys_menu SET name = '商戶集團管理', parent_id = NULL, icon = 'ApartmentOutlined', "
                            + "type = 1, sort_order = 1, system_code = 'merchant' WHERE id = ?",
                    rootId);
        }
        if (rootId == null) {
            log.warn("商戶集團管理目录创建失败，跳过子菜单收敛");
            return;
        }

        // {menuKey, 名称, 排序, 图标}，顺序与源系统菜单一致
        String[][] children = {
                {"merchant-settle-list", "商家入駐", "1", "SolutionOutlined"},
                {"merchant-unsettled-list", "未入駐商家", "2", "ClockCircleOutlined"},
                {"merchant-feedback-list", "商家意見", "3", "CommentOutlined"},
                {"merchant-group-list", "集團列表", "4", "ClusterOutlined"},
                {"merchant-role-list", "商家權限配置", "5", "SafetyCertificateOutlined"},
                {"store-info-list", "門店基礎信息管理", "6", "DatabaseOutlined"},
                {"contract-list", "合同管理", "7", "FileTextOutlined"},
                {"brand-list", "集團門店品牌庫管理", "8", "TrademarkOutlined"},
        };
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        grantKeys.put("merchant-group-root", new String[]{"商戶集團管理", null, "1"});
        for (String[] child : children) {
            String menuKey = child[0];
            int sort = Integer.parseInt(child[2]);
            Long menuId = queryMenuIdByKey(menuKey);
            if (menuId == null) {
                // 清理同 menu_key 的软删除残留，避免唯一键 uk_menu_key 冲突
                jdbcTemplate.update("DELETE FROM sys_menu WHERE menu_key = ? AND deleted = 1", menuKey);
                jdbcTemplate.update(
                        "INSERT INTO sys_menu (parent_id, menu_key, name, icon, type, sort_order, status, deleted, system_code) "
                                + "VALUES (?, ?, ?, ?, 2, ?, 1, 0, 'merchant')",
                        rootId, menuKey, child[1], child[3], sort);
            } else {
                jdbcTemplate.update(
                        "UPDATE sys_menu SET name = ?, parent_id = ?, icon = ?, type = 2, sort_order = ?, "
                                + "system_code = 'merchant' WHERE id = ?",
                        child[1], rootId, child[3], sort, menuId);
            }
            grantKeys.put(menuKey, new String[]{child[1], "merchant-group-root", child[2]});
        }
        ensureAdminMenuGrants(grantKeys);
        log.info("商家中台：商戶集團管理目录与 {} 个子菜单已按源系统结构收敛", children.length);
    }

    /**
     * 集團權限(運營主管) 从商家中台迁到权限管理系统（iam）（幂等）。
     * <p>门店账号后续主要操作商家经营系统菜单，集团侧角色授权属平台治理面，故从「商戶集團管理」目录摘出，
     * 提升为 iam 顶级菜单；图标改 TeamOutlined（与 iam 现有 SafetyCertificateOutlined 区分）。
     */
    private void moveMerchantRoleMenuToIam() {
        Long menuId = queryMenuIdByKey("merchant-role-list");
        if (menuId == null) {
            return;
        }
        jdbcTemplate.update(
                "UPDATE sys_menu SET parent_id = NULL, name = '商家權限配置', icon = 'TeamOutlined', "
                        + "type = 1, sort_order = 5, system_code = 'iam' WHERE id = ?",
                menuId);
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        grantKeys.put("merchant-role-list", new String[]{"商家權限配置", null, "5"});
        ensureAdminMenuGrants(grantKeys);
        log.info("集團權限(運營主管) 已从商家中台迁至权限管理系统（iam）");
    }

    /**
     * 批次2：外賣到家系统的菜单一次性落库（幂等）。
     * <p>与 seedSystemMenus 收敛到同一状态：根节点 type=1 目录、叶子 type=2 直达页，
     * system_code 显式写入（不依赖 propagateSystemToDescendants 的旧版本门控），
     * 并回填 sys_menu.actions 可授动作集，否则这些动作只能在内置 admin 下能用。
     * <p>已存在则只对齐名称/层级/归属/排序（与 batch1 同款取舍）：会覆盖「菜單配置」页对
     * 本批 10 个菜单的自定义，这是菜单结构按源系统对齐的必要代价。
     * <p>團購到店（批次3）与超市百貨（批次4）的菜单待各自接口与页面就绪后另挂版本键落库。
     */
    private void seedBusinessVerticalMenus() {
        // {menuKey, 名称, 父级(null=顶级), 排序, 图标, systemCode, 可授动作 CSV, 菜单类型}
        // 2026-12-14 恢复层级（用户要求）：門店管理 / 商品管理 / 訂單中心三个目录，叶子仍为 type=2=页面，
        // 目录本身 type=1 且不带路径——门户入口只认带路径的页面节点，目录不能占入口。
        Object[][] menus = {
                {"delivery-store-mgmt", "門店管理", null, "1", "HomeOutlined", "delivery", null, "1"},
                {"delivery-product-mgmt", "商品管理", null, "2", "ShoppingOutlined", "delivery", null, "1"},
                {"delivery-order-center", "訂單中心", null, "3", "CarryOutOutlined", "delivery", null, "1"},
                {"delivery-store-list", "門店列表", "delivery-store-mgmt", "1", "ShopOutlined", "delivery", "view,export", "2"},
                {"delivery-store-category", "門店營業品類", "delivery-store-mgmt", "2", "AppstoreOutlined", "delivery", "view,create,edit,delete", "2"},
                {"delivery-product-list", "商品列表", "delivery-product-mgmt", "1", "ProfileOutlined", "delivery", "view,create,edit,shelf,audit,delete", "2"},
                {"delivery-product-category", "商品平台分類", "delivery-product-mgmt", "2", "FolderOutlined", "delivery", "view,create,edit,delete", "2"},
                {"delivery-product-tag", "商品標籤", "delivery-product-mgmt", "3", "TagsOutlined", "delivery", "view,create,edit,delete", "2"},
                {"delivery-product-param", "商品參數", "delivery-product-mgmt", "4", "SlidersOutlined", "delivery", "view,create,edit,delete", "2"},
                {"delivery-order-list", "訂單列表", "delivery-order-center", "1", "OrderedListOutlined", "delivery", "view,export", "2"},
                {"delivery-refund-order", "退款訂單", "delivery-order-center", "2", "ReconciliationOutlined", "delivery", "view,export", "2"},
                {"delivery-refund-reason", "退款理由", "delivery-order-center", "3", "FileDoneOutlined", "delivery", "view,create,edit,disable,delete", "2"},
        };
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        seedVerticalMenus(menus, grantKeys, "批次2 外賣到家");
    }

    /**
     * 團購到店系統·門店管理域菜单种子（商家中台批次3 第一段）。
     * <p>商品域与订单中心各挂独立版本键，随各自页面同批落：菜单先于页面存在，
     * 会让侧边栏出现“点进去什么都没有”的空入口，并当场打红 check:routes/menuPermissionCoverage。
     */
    private void seedGroupbuyStoreMenus() {
        // {menuKey, 名称, 父级(null=顶级), 排序, 图标, systemCode, 可授动作 CSV, 菜单类型}
        // 同外賣侧：門店管理 / 商品管理 / 訂單中心三个目录（2026-12-14 恢复层级）。
        Object[][] menus = {
                {"groupbuy-store-mgmt", "門店管理", null, "1", "HomeOutlined", "groupbuy", null, "1"},
                {"groupbuy-product-mgmt", "商品管理", null, "2", "ShoppingOutlined", "groupbuy", null, "1"},
                {"groupbuy-order-center", "訂單中心", null, "3", "CarryOutOutlined", "groupbuy", null, "1"},
                {"groupbuy-store-list", "團購門店列表", "groupbuy-store-mgmt", "1", "ShopOutlined", "groupbuy", "view,export", "2"},
                {"groupbuy-store-category", "門店分類", "groupbuy-store-mgmt", "2", "ApartmentOutlined", "groupbuy", "view,create,edit,delete", "2"},
                {"groupbuy-refund-reason", "退款原因", "groupbuy-order-center", "4", "FileDoneOutlined", "groupbuy", "view,create,edit,delete", "2"},
                {"groupbuy-store-district", "自定義商圈", "groupbuy-store-mgmt", "3", "EnvironmentOutlined", "groupbuy", "view,create,edit,disable,delete", "2"},
                {"groupbuy-store-facility", "門店服務設施", "groupbuy-store-mgmt", "4", "ToolOutlined", "groupbuy", "view,create,edit,delete", "2"},
        };
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        seedVerticalMenus(menus, grantKeys, "批次3 團購到店門店域");
    }

    /**
     * 團購到店商品管理域菜单（批次3 第二段）。
     * <p>商品分类的行操作只有 編輯/隱藏/顯示（源系统菜单名即「主管勿刪」），
     * 因此本菜单不给 delete 动作；商品列表多一个 shelf 动作专管上下架。
     */
    private void seedGroupbuyProductMenus() {
        // {menuKey, 名称, 父级(null=顶级), 排序, 图标, systemCode, 可授动作 CSV, 菜单类型}
        Object[][] menus = {
                {"groupbuy-product-list", "商品列表", "groupbuy-product-mgmt", "1", "ProfileOutlined", "groupbuy", "view,create,edit,shelf,delete,export", "2"},
                {"groupbuy-product-category", "商品分類", "groupbuy-product-mgmt", "2", "FolderOutlined", "groupbuy", "view,create,edit,disable", "2"},
                {"groupbuy-points-template", "積分抵扣模板", "groupbuy-product-mgmt", "3", "PayCircleOutlined", "groupbuy", "view,create,edit,delete", "2"},
                {"groupbuy-product-tag", "商品標籤", "groupbuy-product-mgmt", "4", "TagsOutlined", "groupbuy", "view,create,edit,delete", "2"},
        };
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        seedVerticalMenus(menus, grantKeys, "批次3 團購到店商品域");
    }

    /**
     * 團購到店订单中心菜单（批次3 第三段）。
     * <p>四个台账只读，因此动作集不超过 view,export；高频词是本批唯一可写域，给全 CRUD。
     * 口径必须与前端 MENU_ACTIONS_MAP 逐字一致，不一致会让授权中心勾不到、接口又真认这个动作。
     */
    private void seedGroupbuyOrderMenus() {
        // {menuKey, 名称, 父级(null=顶级), 排序, 图标, systemCode, 可授动作 CSV, 菜单类型}
        Object[][] menus = {
                {"groupbuy-order-list", "團購訂單", "groupbuy-order-center", "1", "AccountBookOutlined", "groupbuy", "view,export", "2"},
                {"groupbuy-verification", "核銷碼管理", "groupbuy-order-center", "2", "BarcodeOutlined", "groupbuy", "view,export", "2"},
                {"groupbuy-appointment", "預約單管理", "groupbuy-order-center", "3", "CalendarOutlined", "groupbuy", "view,export", "2"},
                {"groupbuy-review", "訂單評價管理", "groupbuy-order-center", "5", "StarOutlined", "groupbuy", "view,export", "2"},
                {"groupbuy-review-keyword", "評價高頻詞", "groupbuy-order-center", "6", "FireOutlined", "groupbuy", "view,create,edit,disable,delete", "2"},
        };
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        seedVerticalMenus(menus, grantKeys, "批次3 團購到店订单中心");
    }

    /**
     * 超市百貨菜单（批次4）。
     * <p>菜单面只覆盖带 channel 列的四张表（分類/商品/訂單/退款單）+ 门店视图；
     * 標籤/參數/退款理由无 channel 列（全局字典），再造一份超市菜单就是两份字典真值，所以不种。
     * <p>动作集必须与前端 MENU_ACTIONS_MAP 逐字一致；門店列表沿用商家中台的视图页，
     * 取数同口径，只多一个 bizType=superMarket 过滤。
     */
    private void seedSupermarketMenus() {
        // {menuKey, 名称, 父级(null=顶级), 排序, 图标, systemCode, 可授动作 CSV, 菜单类型}
        Object[][] menus = {
                {"supermarket-store-mgmt", "門店管理", null, "1", "HomeOutlined", "supermarket", null, "1"},
                {"supermarket-product-mgmt", "商品管理", null, "2", "ShoppingOutlined", "supermarket", null, "1"},
                {"supermarket-order-center", "訂單中心", null, "3", "CarryOutOutlined", "supermarket", null, "1"},
                {"supermarket-store-list", "超市門店列表", "supermarket-store-mgmt", "1", "ShopOutlined", "supermarket", "view,export", "2"},
                {"supermarket-store-category", "經營品類", "supermarket-store-mgmt", "2", "ApartmentOutlined", "supermarket", "view,create,edit,delete", "2"},
                {"supermarket-product-category", "商品分類", "supermarket-product-mgmt", "1", "FolderOpenOutlined", "supermarket", "view,create,edit,delete", "2"},
                {"supermarket-product-list", "商品列表", "supermarket-product-mgmt", "2", "ProfileOutlined", "supermarket", "view,create,edit,shelf,delete", "2"},
                {"supermarket-order-list", "訂單列表", "supermarket-order-center", "1", "AccountBookOutlined", "supermarket", "view,export", "2"},
                {"supermarket-refund-order", "退款訂單", "supermarket-order-center", "2", "RollbackOutlined", "supermarket", "view,export", "2"},
        };
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        seedVerticalMenus(menus, grantKeys, "批次4 超市百貨");
    }

    /**
     * 业务垂直系统菜单扁平化（2026-12-13 用户拍定）。
     * <p>进入系统后再看到一层与系统同名的「外賣到家/團購到店」目录是冗余信息，
     * 因此子菜单整体升一级（原二级→一级），根目录直接退役。
     * <p>提升后必须保留 type=2=页面：{@code pickFirstEntryPath} 只认 type=2 且带路径的节点，
     * 误改成目录会让系统卡片点进去取不到入口。
     * <p>根目录自身的授权一并删除，否则授权中心会残留指向已删菜单的幽灵勾选。
     */
    private void flattenVerticalMenus() {
        for (String rootKey : List.of("delivery-root", "groupbuy-root")) {
            Long rootId = queryMenuIdByKey(rootKey);
            if (rootId == null) {
                // 全新库直接按扁平结构种菜单，不存在需要收敛的根目录
                continue;
            }
            int promoted = jdbcTemplate.update(
                    "UPDATE sys_menu SET parent_id = NULL, type = 2, updated_by = 'system' "
                            + "WHERE parent_id = ? AND deleted = 0", rootId);
            int roleGrants = jdbcTemplate.update("DELETE FROM sys_role_menu WHERE menu_id = ?", rootId);
            int deptGrants = jdbcTemplate.update("DELETE FROM sys_department_menu WHERE menu_id = ?", rootId);
            jdbcTemplate.update("UPDATE sys_menu SET deleted = 1, updated_by = 'system' WHERE id = ?", rootId);
            log.info("菜单扁平化：{} 提升 {} 个子菜单为顶级，清理根目录授权 角色 {} 条 / 部门 {} 条",
                    rootKey, promoted, roleGrants, deptGrants);
        }
    }

    /** 后置校验：不得再有未删菜单挂在两个业务根目录下（新库本就没种根，同样为 0） */
    private void verifyVerticalMenuFlatten() {
        Long leftovers = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu c JOIN sys_menu p ON c.parent_id = p.id "
                        + "WHERE c.deleted = 0 AND p.menu_key IN ('delivery-root', 'groupbuy-root')",
                Long.class);
        if (leftovers != null && leftovers > 0) {
            throw new IllegalStateException("仍有 " + leftovers + " 个菜单挂在已退役的业务根目录下");
        }
    }

    /** 业务垂直系统菜单的共用落库与回填：新建写全字段，已存在只对齐名称/层级/归属/排序，动作仅在空值时回写 */
    private void seedVerticalMenus(Object[][] menus, Map<String, String[]> grantKeys, String label) {
        int created = 0;
        for (Object[] item : menus) {
            String menuKey = (String) item[0];
            String name = (String) item[1];
            String parentKey = (String) item[2];
            int sort = Integer.parseInt((String) item[3]);
            String icon = (String) item[4];
            String systemCode = (String) item[5];
            String actions = (String) item[6];
            // 顶级页面菜单（type=2）与顶级目录（type=1）都合法：业务垂直系统扁平化后，
            // 菜单直接挂在系统下但仍是可进入的页面，不能因为 parentKey 为空就被当成目录。
            int type = item.length > 7 ? Integer.parseInt((String) item[7]) : (parentKey == null ? 1 : 2);
            Long parentId = parentKey == null ? null : queryMenuIdByKey(parentKey);
            if (parentKey != null && parentId == null) {
                log.warn("業務菜單 {} 的父級 {} 不存在，本次跳過", menuKey, parentKey);
                continue;
            }
            Long menuId = queryMenuIdByKey(menuKey);
            if (menuId == null) {
                jdbcTemplate.update("DELETE FROM sys_menu WHERE menu_key = ? AND deleted = 1", menuKey);
                jdbcTemplate.update(
                        "INSERT INTO sys_menu (parent_id, menu_key, name, icon, type, sort_order, actions, system_code, status, deleted, updated_by) "
                                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 'system')",
                        parentId, menuKey, name, icon, type, sort, actionsJson(actions), systemCode);
                created++;
            } else {
                jdbcTemplate.update(
                        "UPDATE sys_menu SET parent_id = ?, name = ?, icon = ?, type = ?, sort_order = ?, system_code = ? "
                                + "WHERE id = ?",
                        parentId, name, icon, type, sort, systemCode, menuId);
                if (actions != null) {
                    jdbcTemplate.update("UPDATE sys_menu SET actions = ? WHERE id = ? "
                                    + "AND (actions IS NULL OR actions = '' OR actions = '[]')",
                            actionsJson(actions), menuId);
                }
            }
            grantKeys.put(menuKey, new String[]{name, parentKey, String.valueOf(sort)});
        }
        ensureAdminMenuGrants(grantKeys);
        log.info("商家中台 {} 菜單已就緒：共 {} 個（新建 {} 個）", label, menus.length, created);
    }

    /** 动作 CSV → sys_menu.actions 的 JSON 数组字面量 */
    private static String actionsJson(String actions) {
        if (actions == null || actions.isBlank()) {
            return null;
        }
        return "[\"" + String.join("\",\"", actions.split(",")) + "\"]";
    }

    /**
     * 專屬贈送菜單（贈送管理下第 3 個葉子）一次性落庫（冪等）。
     * <p>存量庫的 {@code V_MENU_SEED} 已記賬、seedSystemMenus 不會重跑，故掛獨立版本鍵；
     * 新庫由 seedSystemMenus 的 menus.put 直接寫入，兩條路徑收斂到同一狀態。
     * <p>system_code 顯式寫入 ads（不依賴父級級聯的舊版本門控），actions 與前端
     * MENU_ACTIONS_MAP 逐字一致（view,export），否則授權中心勾不到、接口又真認這個動作。
     * <p>菜單必須與頁面同批落地：先種菜單會讓 check:menu / check:routes 當場變紅並留下空入口。
     */
    private void seedGiftExclusiveMenu() {
        // {menuKey, 名称, 父级, 排序, 图标, systemCode, 可授动作 CSV, 菜单类型}
        Object[][] menus = {
                {"gift-exclusive", "專屬贈送", "gift-manage", "3", "StarOutlined", "ads", "view,export", "2"},
        };
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        seedVerticalMenus(menus, grantKeys, "專屬贈送");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Exclusive Gifts' WHERE menu_key = 'gift-exclusive' "
                + "AND deleted = 0 AND (name_en IS NULL OR name_en = '')");
        // 菜單結構變化會改變權限判定結果，必須全局失效權限緩存（含 revision 遞增，多副本下次讀自動重載）
        permissionService.evictAll();
    }

    /** 后置校验：菜单必须存在且挂在赠送管理下，否则不记版本、下次启动重试 */
    private void verifyGiftExclusiveMenu() {
        Long menuId = queryMenuIdByKey("gift-exclusive");
        Long parentId = queryMenuIdByKey("gift-manage");
        if (menuId == null || parentId == null) {
            throw new IllegalStateException("專屬贈送菜單或贈送管理父菜單不存在");
        }
        Integer aligned = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu WHERE id = ? AND parent_id = ? AND deleted = 0",
                Integer.class, menuId, parentId);
        if (aligned == null || aligned == 0) {
            throw new IllegalStateException("專屬贈送菜單未掛在贈送管理下");
        }
    }

    /**
     * v47: 门店管理拆分为「外賣到家／團購到店」两个二级菜单的一次性收敛（幂等）。
     * <ul>
     *   <li>把存量持有 store-list 的角色/部门授权笛卡尔复制到两个子菜单，避免拆分瞬间非管理员全部失权；</li>
     *   <li>存量 store-list 由可直达页面（type=2）改为目录（type=1）——种子只对新建菜单写 type，存量行必须显式修正，
     *       否则目录仍可直达且 pickFirstEntryPath 取不到子菜单入口；</li>
     *   <li>子菜单 system_code 继承父级，保证门户按系统裁剪时不被剪掉。</li>
     * </ul>
     */
    private void splitStoreMenus() {
        Long storeListId = queryMenuIdByKey("store-list");
        if (storeListId == null) {
            log.warn("拆分门店菜单: store-list 不存在, 跳过授权复制");
            return;
        }
        for (String childKey : List.of("store-delivery", "store-groupbuy")) {
            Long childId = queryMenuIdByKey(childKey);
            if (childId == null) {
                log.warn("拆分门店菜单: 子菜单 [{}] 不存在, 跳过授权复制", childKey);
                continue;
            }
            jdbcTemplate.update(
                    "INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions) "
                            + "SELECT rm.role_id, ?, rm.actions FROM sys_role_menu rm WHERE rm.menu_id = ?",
                    childId, storeListId);
            jdbcTemplate.update(
                    "INSERT IGNORE INTO sys_department_menu (dept_id, menu_id, actions) "
                            + "SELECT dm.dept_id, ?, dm.actions FROM sys_department_menu dm WHERE dm.menu_id = ?",
                    childId, storeListId);
        }
        jdbcTemplate.update("UPDATE sys_menu SET type = 1 WHERE menu_key = 'store-list' AND deleted = 0 AND type <> 1");
        // 子菜单 system_code 继承父级：先读父级值再单表更新，避免「UPDATE ... JOIN 同表」在 H2 测试库不可用。
        String parentSystem = jdbcTemplate.queryForObject(
                "SELECT system_code FROM sys_menu WHERE id = ?", String.class, storeListId);
        if (parentSystem != null) {
            jdbcTemplate.update(
                    "UPDATE sys_menu SET system_code = ? WHERE menu_key IN ('store-delivery','store-groupbuy') "
                            + "AND deleted = 0 AND (system_code IS NULL OR system_code <> ?)",
                    parentSystem, parentSystem);
        }
        log.info("门店菜单拆分收敛完成：已复制存量 store-list 授权至两个子菜单，store-list 转为目录，子菜单继承 system_code");
    }

    /**
     * v44: 规则菜单拆分的一次性收敛（幂等）。
     * <ul>
     *   <li>将存量持有 rule-config 的角色/部门授权笛卡尔复制到 5 个新子菜单 + rule-center 目录 + asset-basic
     *       （公司品牌/购买公司字典控制器的新归属），避免拆分瞬间非管理员全部失权。</li>
     *   <li>回填新菜单的 system_code='platform'（propagateSystemToDescendants 受旧版本门控不会重跑）。</li>
     *   <li>强制将存量 rule-config 菜单名从旧默认「規則配置」改为「規則總覽」（用户自定义名不受影响）。</li>
     * </ul>
     */
    private void splitRuleConfigMenus() {
        Long ruleConfigId = queryMenuIdByKey("rule-config");
        // 存量持有 rule-config 的授权来源菜单：若已无 rule-config 授权则无需复制
        List<String> newKeys = List.of(
                "rule-center", "rule-ad-sales", "rule-gift", "rule-security", "rule-algorithm", "rule-seq",
                "asset-basic");
        if (ruleConfigId != null) {
            for (String childKey : newKeys) {
                Long childId = queryMenuIdByKey(childKey);
                if (childId == null) {
                    log.warn("拆分规则菜单: 子菜单 [{}] 不存在, 跳过授权复制", childKey);
                    continue;
                }
                // 角色授权复制（INSERT IGNORE 幂等, 唯一键 role+menu 冲突时不覆盖）
                jdbcTemplate.update(
                        "INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions) "
                                + "SELECT rm.role_id, ?, rm.actions FROM sys_role_menu rm WHERE rm.menu_id = ?",
                        childId, ruleConfigId);
                // 部门授权复制
                jdbcTemplate.update(
                        "INSERT IGNORE INTO sys_department_menu (dept_id, menu_id, actions) "
                                + "SELECT dm.dept_id, ?, dm.actions FROM sys_department_menu dm WHERE dm.menu_id = ?",
                        childId, ruleConfigId);
            }
        }
        // system_code 回填 platform
        addColumnIfAbsent("sys_menu", "system_code",
                "ALTER TABLE sys_menu ADD COLUMN system_code VARCHAR(32) DEFAULT NULL "
                        + "COMMENT '归属系统编码；顶级菜单必填，叶子菜单继承父级；NULL 表示暂未归属'");
        jdbcTemplate.update(
                "UPDATE sys_menu SET system_code = 'platform' "
                        + "WHERE menu_key IN ('rule-center','rule-ad-sales','rule-gift','rule-security','rule-algorithm','rule-seq') AND deleted = 0");
        // 强制重命名存量 rule-config 旧默认名（种子对非占位名不覆盖, 此处专项处理）
        jdbcTemplate.update(
                "UPDATE sys_menu SET name = '規則總覽' WHERE menu_key = 'rule-config' AND deleted = 0 AND name = '規則配置'");
        log.info("规则菜单拆分收敛完成：已复制存量 rule-config 授权至新子菜单与 asset-basic，回填 system_code，重命名总览");
    }

    /**
     * 規則中心「時段配置」子菜單一次性落庫（冪等）。
     * <p>時段是全系統公共口徑：廣告購買的時段顯示、訂單推廣狀態判定、後續商家主營時段都讀同一份
     * sys_config（meal_slot_*_range），因此獨立成規則中心版塊，不掛在廣告投放規則下。
     * <p>actions 與前端 MENU_ACTIONS_MAP 逐字一致（view,edit），否則授權中心勾不到、接口又不認這個動作。
     * <p>菜單與頁面同批落地（規則中心版塊與路由已在前端就緒），不會留下空入口。
     */
    private void seedRuleMealSlotMenu() {
        // {menuKey, 名称, 父级, 排序, 图标, systemCode, 可授动作 CSV, 菜单类型}
        Object[][] menus = {
                {"rule-meal-slot", "時段配置", "rule-center", "6", "ClockCircleOutlined", "platform", "view,edit", "2"},
        };
        Map<String, String[]> grantKeys = new LinkedHashMap<>();
        seedVerticalMenus(menus, grantKeys, "規則中心時段配置");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Meal Period Rules' WHERE menu_key = 'rule-meal-slot' "
                + "AND deleted = 0 AND (name_en IS NULL OR name_en = '')");
        // 規則總覽按菜單權限過濾版塊：已持有其它規則子菜單的角色/部門必須同時拿到本菜單，
        // 否則新板塊上線瞬間只有 admin 能進（INSERT IGNORE 冪等，不覆蓋已自定義的 actions）。
        Long targetId = queryMenuIdByKey("rule-meal-slot");
        if (targetId != null) {
            for (String siblingKey : List.of("rule-ad-sales", "rule-gift", "rule-security", "rule-algorithm", "rule-seq")) {
                Long siblingId = queryMenuIdByKey(siblingKey);
                if (siblingId == null) {
                    continue;
                }
                jdbcTemplate.update("INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions) "
                                + "SELECT rm.role_id, ?, rm.actions FROM sys_role_menu rm WHERE rm.menu_id = ?",
                        targetId, siblingId);
                jdbcTemplate.update("INSERT IGNORE INTO sys_department_menu (dept_id, menu_id, actions) "
                                + "SELECT dm.dept_id, ?, dm.actions FROM sys_department_menu dm WHERE dm.menu_id = ?",
                        targetId, siblingId);
            }
        }
        // 菜單結構變化會改變權限判定結果，必須全局失效權限緩存（含 revision 遞增，多副本下次讀自動重載）
        permissionService.evictAll();
    }

    /** 后置校驗：菜單必須存在、挂在規則中心下、是可進入的頁面（type=2）且已歸屬 platform */
    private void verifyRuleMealSlotMenu() {
        Long ready = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu c JOIN sys_menu p ON c.parent_id = p.id "
                        + "WHERE c.menu_key = 'rule-meal-slot' AND c.deleted = 0 AND c.type = 2 "
                        + "AND c.system_code = 'platform' AND p.menu_key = 'rule-center' AND p.deleted = 0",
                Long.class);
        if (ready == null || ready == 0) {
            throw new IllegalStateException("規則中心「時段配置」菜單未就緒（層級/類型/歸屬任一不符）");
        }
    }

    /** 修复转账/合并流程批次号唯一约束：从 (batch_no) 改为 (batch_no, group_code) */
    private void fixFinBatchUniqueKey() {
        try {
            // 检查旧索引是否存在
            Integer oldIdx = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM information_schema.STATISTICS "
                            + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'biz_fin_batch' AND INDEX_NAME = 'uk_fin_batch_no'",
                    Integer.class);
            if (oldIdx != null && oldIdx > 0) {
                jdbcTemplate.execute("ALTER TABLE biz_fin_batch DROP INDEX uk_fin_batch_no");
                jdbcTemplate.execute("ALTER TABLE biz_fin_batch ADD UNIQUE KEY uk_fin_batch_no_group (batch_no, group_code)");
                log.info("已修复 biz_fin_batch 唯一约束: (batch_no) → (batch_no, group_code)");
            }
        } catch (Exception e) {
            log.warn("修复 biz_fin_batch 唯一约束时出错: {}", e.getMessage());
        }
    }

    /**
     * v45: 物理退役一级包装目录（每次启动幂等自愈）。
     * <p>做三件事，顺序不可颠倒：先把子菜单提升为顶级（保留 type/sort/system_code，
     * 侧边栏展示顺序不变），再清授权引用，最后连软删除残留一并物理删除。
     * <p>为什么物理删除而不是软删：{@code uk_menu_key} 是全局唯一索引，软删残留会让
     * 种子/初始化器后续重建同 key 菜单时撞唯一键（v44 生产事故模式）。
     */
    private void retireSystemWrapperDirectories() {
        for (String wrapperKey : RETIRED_SYSTEM_WRAPPERS) {
            List<Long> ids = jdbcTemplate.queryForList(
                    "SELECT id FROM sys_menu WHERE menu_key = ?", Long.class, wrapperKey);
            if (ids.isEmpty()) {
                continue;
            }
            for (Long id : ids) {
                int promoted = jdbcTemplate.update(
                        "UPDATE sys_menu SET parent_id = NULL, updated_by = 'system' "
                                + "WHERE parent_id = ? AND deleted = 0", id);
                int roleGrants = jdbcTemplate.update("DELETE FROM sys_role_menu WHERE menu_id = ?", id);
                int deptGrants = jdbcTemplate.update("DELETE FROM sys_department_menu WHERE menu_id = ?", id);
                int removed = jdbcTemplate.update("DELETE FROM sys_menu WHERE id = ?", id);
                log.info("退役一级包装目录 {} (id={}): 提升子菜单 {} 个, 清理授权 角色{}条/部门{}条, 删除菜单 {} 行",
                        wrapperKey, id, promoted, roleGrants, deptGrants, removed);
            }
        }
    }

    /**
     * v44: 集团人事菜单分组化——在 hr 下建 員工檔案/入轉調離/基礎配置 三个二级分组，
     * 把原本平铺的 10 个二级菜单归类；分组为纯结构节点（不进前端受控清单，
     * 叶子菜单授权不变即可见），因此仅需保证 admin 授权回填。
     * <p>v45 起 hr 壳已退役，新库由种子直接建顶级分组，此处早退即可。
     */
    private void migrateHrMenuGroupsV44() {
        Long hrId = queryMenuIdByKey("hr");
        if (hrId == null) {
            log.info("hr 包装目录已退役，人事分组由种子直接建为顶级，跳过 v44 分组迁移");
            return;
        }
        String[][] groups = {
                {"hr-profile", "員工檔案", "FolderOutlined", "Employee Profile"},
                {"hr-lifecycle", "入轉調離", "PartitionOutlined", "Employee Lifecycle"},
                {"hr-config", "基礎配置", "ControlOutlined", "HR Config"},
        };
        for (String[] g : groups) {
            ensureDirectoryMenu(g[0], g[1], hrId, g[2], g[3]);
        }
        // menuKey -> 目标分组（分组与叶子均已由 seedSystemMenus / 上述 ensure 创建）
        Map<String, String> reassign = new LinkedHashMap<>();
        reassign.put("employee-management", "hr-profile");
        reassign.put("login-log", "hr-profile");
        reassign.put("hr-onboarding", "hr-lifecycle");
        reassign.put("hr-regularization", "hr-lifecycle");
        reassign.put("hr-transfer", "hr-lifecycle");
        reassign.put("hr-dimission", "hr-lifecycle");
        // 職位/字典/合同属主数据，归「基礎配置」；組織管理单独提升为一级（见下）
        reassign.put("position-management", "hr-config");
        reassign.put("hr-dict", "hr-config");
        reassign.put("contract-ledger", "hr-config");
        for (Map.Entry<String, String> e : reassign.entrySet()) {
            Long parentId = queryMenuIdByKey(e.getValue());
            if (parentId == null) {
                throw new IllegalStateException("人事分组缺失: " + e.getValue());
            }
            Integer moved = jdbcTemplate.update(
                    "UPDATE sys_menu SET parent_id = ?, updated_by = 'system' WHERE menu_key = ? AND deleted = 0 AND parent_id <> ?",
                    parentId, e.getKey(), parentId);
            log.info("v44 人事菜单归组: {} -> {} (moved={})", e.getKey(), e.getValue(), moved);
        }
        // 新建分组发生在 ensureAdminMenuGrants 之后，此处补授 admin（叶子菜单授权未动，无需 evictAll）
        Long adminRoleId = jdbcTemplate.queryForList(
                "SELECT id FROM sys_role WHERE code = 'admin' LIMIT 1", Long.class)
                .stream().findFirst().orElse(null);
        if (adminRoleId == null) {
            return;
        }
        for (String[] g : groups) {
            Long groupId = queryMenuIdByKey(g[0]);
            if (groupId == null) {
                throw new IllegalStateException("人事分组未就绪: " + g[0]);
            }
            jdbcTemplate.update(
                    "INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions) VALUES (?, ?, ?)",
                    adminRoleId, groupId, "[\"view\"]");
        }
        syncOrganizationDomain();
    }

    /**
     * v44: 组织管理独立成一级菜单域（幂等，迁移与每次启动自愈共用）：
     * 建顶级目录 org-center「組織管理」，原 organization-management 改 key 为
     * org-structure「部門架構」并挂其下（路由 /organization-management 不变，避免存量收藏/深链失效）。
     * menu_id 不变 → 角色/部门授权自动跟随；仅补建新目录的 admin 授权。
     */
    private void syncOrganizationDomain() {
        Long orgCenterId = queryMenuIdByKey("org-center");
        if (orgCenterId == null) {
            jdbcTemplate.update("DELETE FROM sys_menu WHERE menu_key = 'org-center' AND deleted = 1");
            jdbcTemplate.update(
                    "INSERT INTO sys_menu (parent_id, menu_key, name, icon, type, sort_order, status, deleted) "
                            + "VALUES (NULL, 'org-center', '組織管理', 'ApartmentOutlined', 1, 10, 1, 0)");
            orgCenterId = queryMenuIdByKey("org-center");
            log.info("v44 已创建一级菜单域 org-center「組織管理」");
        } else {
            jdbcTemplate.update("UPDATE sys_menu SET parent_id = NULL, type = 1 WHERE id = ? AND (parent_id IS NOT NULL OR type <> 1)", orgCenterId);
        }
        if (orgCenterId == null) {
            throw new IllegalStateException("一级目录 org-center 未就绪");
        }
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Organization Management' "
                + "WHERE id = ? AND (name_en IS NULL OR name_en = '')", orgCenterId);
        // 一级目录归属：与 hr 同域，否则门户 HR 系统导航剪枝会把 org-center 整棵丢弃
        String hrSystemCode = jdbcTemplate.queryForList(
                        "SELECT system_code FROM sys_menu WHERE menu_key = 'hr' AND deleted = 0 LIMIT 1", String.class)
                .stream().filter(Objects::nonNull).findFirst().orElse("hr");
        jdbcTemplate.update("UPDATE sys_menu SET system_code = ? WHERE id = ? AND (system_code IS NULL OR system_code = '')",
                hrSystemCode, orgCenterId);

        // 旧 key 迁移（ID 不变，授权随 menu_id 保留）。
        // uk_menu_key 为全局唯一索引（不含 deleted 列），生产曾因此残留冲突行导致改名撞键、
        // 迁移抛异常 → CommandLineRunner 失败 → 容器反复重启。先幂等清理两类冲突源：
        // 1) 软删残留行改名让路（tombstone 加 -dup{id} 后缀，天然不重复）；
        // 2) 启用态重复行停用让路（status=0 即从菜单树/授权 join 消失，与 LEGACY 停用策略一致）。
        jdbcTemplate.update("UPDATE sys_menu SET menu_key = CONCAT(menu_key, '-dup', id) "
                + "WHERE menu_key = 'org-structure' AND deleted = 1");
        Long structureId = queryMenuIdByKey("org-structure");
        if (structureId != null) {
            int merged = jdbcTemplate.update(
                    "UPDATE sys_menu SET status = 0, updated_by = 'system' "
                            + "WHERE menu_key = 'organization-management' AND deleted = 0 AND status = 1");
            if (merged > 0) {
                log.warn("v44 org-structure 已存在，重复旧菜单 organization-management 已停用合并: merged={}", merged);
            }
        } else {
            Long legacyId = queryMenuIdByKey("organization-management");
            if (legacyId != null) {
                jdbcTemplate.update(
                        "UPDATE sys_menu SET menu_key = 'org-structure', name = '部門架構', parent_id = ?, "
                                + "path = '/organization-management', icon = 'ClusterOutlined', type = 2, updated_by = 'system' "
                                + "WHERE id = ?",
                        orgCenterId, legacyId);
                log.info("v44 organization-management → org-structure「部門架構」");
            }
        }

        Long leafId = queryMenuIdByKey("org-structure");
        if (leafId == null) {
            throw new IllegalStateException("org-structure 菜单不存在，组织域结构未就绪");
        }
        jdbcTemplate.update(
                "UPDATE sys_menu SET parent_id = ?, path = '/organization-management', icon = 'ClusterOutlined', type = 2, "
                        + "name_en = COALESCE(NULLIF(name_en, ''), 'Department Structure') "
                        + "WHERE id = ? AND (parent_id IS NULL OR parent_id <> ? OR path IS NULL OR path = '')",
                orgCenterId, leafId, orgCenterId);

        // admin 补授：目录 view + 叶子全量动作（幂等）
        Long adminRoleId = jdbcTemplate.queryForList(
                "SELECT id FROM sys_role WHERE code = 'admin' LIMIT 1", Long.class)
                .stream().findFirst().orElse(null);
        if (adminRoleId != null) {
            jdbcTemplate.update("INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions) VALUES (?, ?, ?)",
                    adminRoleId, orgCenterId, "[\"view\"]");
            jdbcTemplate.update("INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions) VALUES (?, ?, ?)",
                    adminRoleId, leafId, "[\"view\",\"create\",\"edit\",\"delete\",\"export\"]");
        }
    }

    /** v44: 顶级菜单排序（组织管理独立成一级，插在集團人事之后，其余顺移） */
    private void applyTopLevelMenuSortV44() {
        // v46: 績效考核一级域插在组织管理之后、員工自助之前（不列入则与 ess-center 同为 sort=11，顺序不稳定）
        // v47: 績效台賬一级域（M2）紧跟绩效执行域，不入列就会被 ess-center 等同默认排序挤乱
        // v45: 包装目录已退役，不再列 topOrder；被提升的菜单沿用其组内 sort（1..N），
        //      在各系统独立视图下与退役前的侧边栏顺序一致。
        String[] topOrder = {"home", "merchant_promotion", "group-purchase",
                "org-center", "perf-center", "perf-report-center", "ess-center"};
        for (int i = 0; i < topOrder.length; i++) {
            jdbcTemplate.update(
                    "UPDATE sys_menu SET sort_order = ?, updated_by = 'system' "
                            + "WHERE menu_key = ? AND deleted = 0 AND parent_id IS NULL AND sort_order <> ?",
                    i + 1, topOrder[i], i + 1);
        }
    }

    /** 确保目录型菜单存在（已存在则校正父级与图标），返回其 id */
    private Long ensureDirectoryMenu(String menuKey, String name, Long parentId, String icon, String nameEn) {
        Long id = queryMenuIdByKey(menuKey);
        if (id != null) {
            // 分组图标属于代码侧结构定义（不开放给菜单配置页自定义），直接对齐
            jdbcTemplate.update("UPDATE sys_menu SET parent_id = ?, icon = ? WHERE id = ?", parentId, icon, id);
            return id;
        }
        jdbcTemplate.update("DELETE FROM sys_menu WHERE menu_key = ? AND deleted = 1", menuKey);
        jdbcTemplate.update(
                "INSERT INTO sys_menu (parent_id, menu_key, name, icon, type, sort_order, status, deleted) "
                        + "VALUES (?, ?, ?, ?, 2, 99, 1, 0)",
                parentId, menuKey, name, icon);
        if (nameEn != null) {
            jdbcTemplate.update("UPDATE sys_menu SET name_en = ? WHERE menu_key = ?", nameEn, menuKey);
        }
        log.info("已创建人事分组菜单: {} ({})", menuKey, name);
        return queryMenuIdByKey(menuKey);
    }

    /**
     * 物资管理菜单分组重构强制修正（幂等，每次启动确保结构正确）
     * 1. 删除旧 asset-overview 分组
     * 2. 资产看板改为直达二级菜单
     * 3. 分组排序: 資產看板(1) → 耗材管理(2) → 資產運營(3) → 採購與供應(4) → 基礎數據(5)
     * 4. 确保采购订单存在并挂在采购与供应下
     */
    private void fixAssetMenuGrouping() {
        Long assetMgrId = queryMenuIdByKey("asset-management");
        if (assetMgrId == null) return;

        // 1. 软删除旧的 asset-overview 分组
        jdbcTemplate.update("UPDATE sys_menu SET deleted = 1, updated_by = 'system' WHERE menu_key = 'asset-overview' AND deleted = 0");

        // 2. 资产看板改为直达二级菜单（parent 指向 asset-management，sort=1）
        jdbcTemplate.update(
                "UPDATE sys_menu SET parent_id = ?, sort_order = 1 WHERE menu_key = 'asset-dashboard' AND deleted = 0",
                assetMgrId);

        // 3. 分组排序修正（v41: 新结构）
        Long consumableOpsId = queryMenuIdByKey("consumable-ops");
        Long flowOpsId       = queryMenuIdByKey("asset-flow-ops");
        Long procurementId   = queryMenuIdByKey("eam-procurement");
        Long basicId         = queryMenuIdByKey("asset-basic");
        if (consumableOpsId != null) jdbcTemplate.update("UPDATE sys_menu SET sort_order = 2 WHERE id = ?", consumableOpsId);
        if (flowOpsId       != null) jdbcTemplate.update("UPDATE sys_menu SET sort_order = 3 WHERE id = ?", flowOpsId);
        if (procurementId   != null) jdbcTemplate.update("UPDATE sys_menu SET sort_order = 4 WHERE id = ?", procurementId);
        if (basicId         != null) jdbcTemplate.update("UPDATE sys_menu SET sort_order = 6 WHERE id = ?", basicId);

        // 4. 确保采购订单存在并挂在采购与供应下
        if (procurementId != null) {
            // 使用 ON DUPLICATE KEY UPDATE 兼容已存在但 deleted=1 的旧记录
            jdbcTemplate.update(
                    "INSERT INTO sys_menu (parent_id, menu_key, name, type, sort_order, icon, status, deleted, updated_by) "
                            + "VALUES (?, 'purchase-order', '採購執行', 2, 1, 'FileDoneOutlined', 1, 0, 'system') "
                            + "ON DUPLICATE KEY UPDATE parent_id = VALUES(parent_id), deleted = 0, sort_order = 1, updated_by = 'system'",
                    procurementId);
            // 给 admin 角色授权
            Long adminRoleId2 = jdbcTemplate.queryForObject(
                    "SELECT id FROM sys_role WHERE code = 'admin' LIMIT 1", Long.class);
            if (adminRoleId2 != null) {
                Long poMenuId = jdbcTemplate.queryForObject(
                        "SELECT id FROM sys_menu WHERE menu_key = 'purchase-order' LIMIT 1", Long.class);
                if (poMenuId != null) {
                    jdbcTemplate.update(
                            "INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions) VALUES (?, ?, ?)",
                            adminRoleId2, poMenuId, "[\"view\",\"create\",\"edit\",\"delete\",\"export\"]");
                }
            }
            // 验收入库排序=2
            jdbcTemplate.update("UPDATE sys_menu SET sort_order = 2 WHERE menu_key = 'asset-inbound' AND deleted = 0 AND parent_id = ?", procurementId);
        }

        // 5. 确保 asset-dashboard 的 admin 授权
        Long adminRoleId = jdbcTemplate.queryForObject(
                "SELECT id FROM sys_role WHERE code = 'admin' LIMIT 1", Long.class);
        if (adminRoleId != null) {
            Long dashId = queryMenuIdByKey("asset-dashboard");
            if (dashId != null) {
                jdbcTemplate.update(
                        "INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions) VALUES (?, ?, ?)",
                        adminRoleId, dashId, "[\"view\"]");
            }
        }

        // 6. 确保 param-library 菜单存在并挂在 asset-basic 下
        if (basicId != null) {
            jdbcTemplate.update(
                    "INSERT INTO sys_menu (parent_id, menu_key, name, type, sort_order, icon, status, deleted, updated_by) "
                            + "VALUES (?, 'param-library', '產品參數庫', 2, 4, 'DatabaseOutlined', 1, 0, 'system') "
                            + "ON DUPLICATE KEY UPDATE parent_id = VALUES(parent_id), deleted = 0, sort_order = 4, updated_by = 'system'",
                    basicId);
            // 给 admin 角色授权
            Long adminRoleId2 = jdbcTemplate.queryForObject(
                    "SELECT id FROM sys_role WHERE code = 'admin' LIMIT 1", Long.class);
            if (adminRoleId2 != null) {
                Long plMenuId = jdbcTemplate.queryForObject(
                        "SELECT id FROM sys_menu WHERE menu_key = 'param-library' LIMIT 1", Long.class);
                if (plMenuId != null) {
                    jdbcTemplate.update(
                            "INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions) VALUES (?, ?, ?)",
                            adminRoleId2, plMenuId, "[\"view\",\"create\",\"edit\",\"delete\"]");
                }
            }
        }
    }

    /**
     * v40: 菜单真值自愈（每次启动幂等执行）。
     * <p>
     * 菜单名称的唯一真值源是 sys_menu（用户可在「菜單配置」页改名），因此本方法所有改名
     * 都带「仅当当前名仍为旧默认名」条件，绝不覆盖人工自定义名；层级/排序/icon/name_en 属于
     * 代码侧默认值，缺失或冲突时回填，用于修复历史多初始化器互相覆盖留下的脏数据。
     */
    private void reconcileMenuMasterData() {
        // 1. 正名 / 繁体统一（仅修正仍是旧默认名的记录）
        renameMenuIfLegacy("asset-management", "物資管理", "資產管理(EAM)");
        renameMenuIfLegacy("asset-flow-ops", "資產運營", "資產管理", "資產流轉");
        renameMenuIfLegacy("purchase-order", "採購執行", "採購訂單");
        renameMenuIfLegacy("consumable-item", "耗材檔案", "耗材档案");
        renameMenuIfLegacy("consumable-stock", "耗材庫存", "耗材库存");
        renameMenuIfLegacy("consumable-claim", "耗材領用", "耗材领用");
        // v2.0: 車輛管理 → 用車管理（分组不只是管车，更核心的是用车全流程：档案/办理/台账/自助）
        renameMenuIfLegacy("vehicle-management", "用車管理", "車輛管理");
        renameMenuIfLegacy("consumable-alert", "庫存預警", "库存预警");
        renameMenuIfLegacy("ai-auth-manage", "模型授權管理", "模型授权管理");
        renameMenuIfLegacy("ai-conversation-audit", "對話審計", "对话审计");
        renameMenuIfLegacy("ai-dept-model-auth", "部門模型權控", "部门模型权控");
        renameMenuIfLegacy("ai-emp-model-auth", "員工模型權控", "员工模型权控");
        renameMenuIfLegacy("ai-dept-quota", "部門額度", "部门额度");
        renameMenuIfLegacy("ai-emp-quota", "員工額度", "员工额度");
        renameMenuIfLegacy("ai-quota-manage", "配額管理", "配额管理");
        // AI 模型接入的上游供应商, 与物資管理的實物供應商重名, 改为「模型供應商」区分
        renameMenuIfLegacy("ai-model-provider", "模型供應商", "供应商管理", "供應商管理");
        renameMenuIfLegacy("asset-supplier", "供應商管理", "供应商管理");
        // v41: 資產運營子菜單名稱統一（動詞前置：歸還/調撥/交接/報廢/盤點）
        renameMenuIfLegacy("asset-return",        "歸還資產",   "資產歸還");
        renameMenuIfLegacy("asset-transfer-list", "調撥資產",   "資產調撥");
        renameMenuIfLegacy("asset-handover",      "交接資產",   "資產交接");
        renameMenuIfLegacy("asset-scrap",         "報廢資產",   "資產報廢");
        renameMenuIfLegacy("asset-inventory",     "盤點資產",   "資產盤點");
        // 同步英文名（仅当前值仍为旧默认名时, 不覆盖人工自定义）
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Model Provider' WHERE menu_key = 'ai-model-provider' "
                + "AND deleted = 0 AND name_en = 'Provider Management'");
        // v41: 資產運營子菜單英文名同步（動詞前置）
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Return Asset'       WHERE menu_key = 'asset-return'        AND deleted = 0 AND name_en = 'Asset Return'");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Transfer Asset'     WHERE menu_key = 'asset-transfer-list' AND deleted = 0 AND name_en = 'Asset Transfer'");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Handover Asset'     WHERE menu_key = 'asset-handover'      AND deleted = 0 AND name_en = 'Asset Handover'");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Scrap Asset'        WHERE menu_key = 'asset-scrap'         AND deleted = 0 AND name_en = 'Asset Scrap'");
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Inventory Asset'    WHERE menu_key = 'asset-inventory'     AND deleted = 0 AND name_en = 'Asset Inventory'");
    
        // 2. 层级自愈：基礎配置五个叶子始终挂 asset-basic
        //    （167 菜单重组脚本曾引入 eam-master-data 分组，与种子 asset-basic 同名并存）
        Long basicId = queryMenuIdByKey("asset-basic");
        if (basicId != null) {
            applyMenuSort("asset-basic", "asset-category", "asset-model", "asset-location", "param-library", "asset-tag");
        }
    
        // 3. 清理重组遗留的空目录（仅在无未删除子节点时软删, 不会误删有内容的节点）
        removeEmptyDirectoryMenu("eam-master-data");
        removeEmptyDirectoryMenu("asset-maintenance");
        removeEmptyDirectoryMenu("asset-purchase");
    
        // 4. 停用残留：订单管理入口已统一至广告类型卡片「查看订单」(v28)，从菜单树移除
        jdbcTemplate.update("UPDATE sys_menu SET deleted = 1, updated_by = 'system' "
                + "WHERE menu_key = 'promotion-order-manage' AND deleted = 0 AND status = 0");
    
        // 5. 同父排序唯一化（历史 sort 冲突导致菜单顺序不稳定）
        // v45: asset-management / system-config / hr / i18n-center / promotion_tool 壳已退役，
        //      其子菜单已是顶级，组内 sort 保持 1..N 即可，不再按壳排序。
        applyMenuSort("asset-flow-ops", "asset-list", "asset-claim", "asset-borrow",
                "asset-return", "asset-transfer-list", "asset-handover",
                "asset-repair", "asset-compensation", "asset-scrap", "asset-inventory", "asset-flow");
        // v42: 集团人事子菜单排序唯一化（字典維護/合同台賬 紧跟员工管理）
        // v43: 入转调离四菜单插在员工管理之后
        // v44: 入转调离四菜单收入「入轉調離」分组；分组本身已提升为顶级，只排组内叶子
        //      （排序统一在下方 ensureMenuParent 之后执行，避免归属未修正时排错）
        // v44: 分组归属自愈——一次性迁移 applyOnce 已记版本不再重跑，其后调整过的
        //      父子关系（如 職位管理 由 員工檔案 移到 基礎配置）必须在此兜住
        ensureMenuParent("hr-profile", "employee-management", "login-log", "hr-leave", "hr-leave-quota",
                "hr-certificate");
        ensureMenuParent("hr-lifecycle", "hr-onboarding", "hr-regularization", "hr-transfer", "hr-dimission");
        ensureMenuParent("hr-config", "position-management", "hr-dict", "contract-ledger");
        applyMenuSort("hr-profile", "employee-management", "login-log", "hr-leave", "hr-leave-quota",
                "hr-certificate");
        applyMenuSort("hr-lifecycle", "hr-onboarding", "hr-regularization", "hr-transfer", "hr-dimission");
        applyMenuSort("hr-config", "position-management", "hr-dict", "contract-ledger");
        // v2.0: 考勤假勤分组归属自愈——一次性迁移 applyOnce 已记版本不再重跑，
        //       分组归属与排序必须在此兜住（与 HR 分组同法）
        ensureMenuParent("attendance-ops-group", "attendance-group", "attendance-schedule",
                "attendance-punch", "attendance-exception");
        ensureMenuParent("attendance-basic-group", "attendance-shift", "attendance-holiday");
        ensureMenuParent("attendance-leave-group", "hr-leave", "hr-leave-quota");
        ensureMenuParent("attendance-report-group", "attendance-daily", "attendance-monthly");
        applyMenuSort("attendance-ops-group", "attendance-group", "attendance-schedule",
                "attendance-punch", "attendance-exception");
        applyMenuSort("attendance-basic-group", "attendance-shift", "attendance-holiday");
        applyMenuSort("attendance-leave-group", "hr-leave", "hr-leave-quota");
        applyMenuSort("attendance-report-group", "attendance-daily", "attendance-monthly");
        // v44: 组织域一级菜单排序（顶级 + 域内）与存量 key/名称/路由自愈
        applyMenuSort("org-center", "org-structure");
        // v45: 員工自助域内排序（ESS 菜单由 hrEssSchemaInitializer 一次性建，此处兜归属顺序）
        // v46: 绩效自助叶 ess-performance 由 HrPerfSchemaInitializer 建，纳入同一顺序清单防止未列出的叶子漂到首位
        applyMenuSort("ess-center", "ess-leave", "ess-requests", "ess-profile", "ess-certificate",
                "ess-performance");
        applyMenuSort("perf-center", "hr-perf-admin", "hr-perf-review", "hr-perf-calibration");
        // v47: 績效台賬域内排序（菜单由 HrPerfReportSchemaInitializer 建，此处兜归属顺序）
        applyMenuSort("perf-report-center", "hr-perf-ledger", "hr-perf-audit", "hr-perf-appeal");
        applyTopLevelMenuSortV44();
        try {
            syncOrganizationDomain();
        } catch (Exception e) {
            // 自愈路径不阻断启动：下一轮启动重试（一次性迁移路径仍按不吞异常原则抛出）
            log.error("v44 组织域结构自愈失败（下次启动重试）: {}", e.getMessage(), e);
        }
        renameMenuIfLegacy("org-structure", "部門架構", "組織管理", "organization-management");
        // v44 补丁：目录分组图标不开放给菜单配置页自定义，直接对齐代码侧定义
        // （hr-profile 历史值 IdcardOutlined 与子菜单「職位管理」冲突、后一版 SolutionOutlined 又与
        //  oa-center 重复，统一为 FolderOutlined；迁移已记版本不会重跑，故在每次启动定向修正）
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'FolderOutlined', updated_by = 'system' "
                + "WHERE menu_key = 'hr-profile' AND deleted = 0 AND icon IN ('IdcardOutlined', 'SolutionOutlined')");
        // 職位管理图标定向修正（历史写入过 TeamOutlined，与一级 hr 根重复）
        jdbcTemplate.update("UPDATE sys_menu SET icon = 'IdcardOutlined', updated_by = 'system' "
                + "WHERE menu_key = 'position-management' AND deleted = 0 AND icon = 'TeamOutlined'");
        // org-structure 英文名定向修正（旧值为 Organization，与新一级域 org-center 撞名）
        jdbcTemplate.update("UPDATE sys_menu SET name_en = 'Department Structure', updated_by = 'system' "
                + "WHERE menu_key = 'org-structure' AND deleted = 0 AND name_en = 'Organization'");
        // v45: i18n-center 壳已退役，翻譯中心五个顶级菜单沿用组内 sort 1..5
        applyMenuSort("merchant_promotion", "promotion-dashboard", "promotion-algorithm", "promotion-slot-config",
                "promotion-waterfall", "gift-manage", "ad-sales", "promotion-word-library", "traffic-sandbox");
    
        // 6. 图标回填：DB 未配置 icon 时取代码默认值（「菜單配置」页自定义过的不覆盖）
        MENU_ICON_DEFAULTS.forEach((menuKey, icon) -> jdbcTemplate.update(
                "UPDATE sys_menu SET icon = ? WHERE menu_key = ? AND deleted = 0 AND (icon IS NULL OR icon = '')",
                icon, menuKey));

        // 7. system_code 叶子继承：种子新建的菜单（如 v42 的 hr-dict/contract-ledger）system_code 为 NULL，
        //    而 core:system-portal 的一次性继承迁移不会为其重跑；此处每次启动幂等补齐，
        //    保证锁系统视图的导航剪枝与系统准入正确（仅处理 NULL 且父级已有非 portal 归属的行）。
        for (int i = 0; i < 6; i++) {
            int affected = jdbcTemplate.update(
                    "UPDATE sys_menu c "
                            + "JOIN sys_menu p ON c.parent_id = p.id "
                            + "SET c.system_code = p.system_code "
                            + "WHERE c.system_code IS NULL AND p.system_code IS NOT NULL AND p.system_code <> 'portal' "
                            + "AND c.deleted = 0 AND p.deleted = 0");
            if (affected == 0) {
                break;
            }
        }
    }
    
    /** 菜单改名：仅当当前名为旧默认名时才改, 保留用户在「菜單配置」页的自定义名 */
    private void renameMenuIfLegacy(String menuKey, String newName, String... legacyNames) {
        List<String> legacy = new ArrayList<>();
        for (String old : legacyNames) {
            if (!old.equals(newName)) legacy.add(old);
        }
        if (legacy.isEmpty()) {
            return;
        }
        StringBuilder placeholders = new StringBuilder();
        for (int i = 0; i < legacy.size(); i++) {
            if (i > 0) {
                placeholders.append(", ");
            }
            placeholders.append('?');
        }
        List<Object> args = new ArrayList<>();
        args.add(newName);
        args.add(menuKey);
        args.addAll(legacy);
        int affected = jdbcTemplate.update(
                "UPDATE sys_menu SET name = ?, updated_by = 'system' "
                        + "WHERE menu_key = ? AND deleted = 0 AND name IN (" + placeholders + ")",
                args.toArray());
        if (affected > 0) {
            log.info("菜单正名: {} → 「{}」", menuKey, newName);
        }
    }
    
    /** 按给定顺序重写子菜单 sort_order（仅修正不一致的行, 幂等） */
    private void applyMenuSort(String parentKey, String... childKeysInOrder) {
        Long parentId = queryMenuIdByKey(parentKey);
        if (parentId == null) {
            return;
        }
        for (int i = 0; i < childKeysInOrder.length; i++) {
            jdbcTemplate.update(
                    "UPDATE sys_menu SET sort_order = ?, updated_by = 'system' "
                            + "WHERE menu_key = ? AND deleted = 0 AND parent_id = ? AND sort_order != ?",
                    i + 1, childKeysInOrder[i], parentId, i + 1);
        }
    }
    
    /**
     * 强制把子菜单挂到指定父菜单下（幂等，只在父级不一致时更新）。
     * 与 applyMenuSort 配套：一次性迁移 applyOnce 记录版本后不再重跑，
     * 其后对分组归属的调整必须由每次启动的 reconcile 兜住，否则存量库结构停留在旧版本。
     */
    private void ensureMenuParent(String parentKey, String... childKeys) {
        Long parentId = queryMenuIdByKey(parentKey);
        if (parentId == null) {
            return;
        }
        for (String childKey : childKeys) {
            int moved = jdbcTemplate.update(
                    "UPDATE sys_menu SET parent_id = ?, updated_by = 'system' "
                            + "WHERE menu_key = ? AND deleted = 0 AND parent_id IS NOT NULL AND parent_id <> ?",
                    parentId, childKey, parentId);
            if (moved > 0) {
                log.info("菜单归属修正: {} → {} (rows={})", childKey, parentKey, moved);
            }
        }
    }
    
    /** 软删除无子节点的空目录菜单（目录点开无任何内容, 属于重组残留） */
    private void removeEmptyDirectoryMenu(String menuKey) {
        Long id = queryMenuIdByKey(menuKey);
        if (id == null) {
            return;
        }
        Integer children = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu WHERE parent_id = ? AND deleted = 0", Integer.class, id);
        if (children != null && children > 0) {
            return;
        }
        jdbcTemplate.update("DELETE FROM sys_role_menu WHERE menu_id = ?", id);
        jdbcTemplate.update("UPDATE sys_menu SET deleted = 1, updated_by = 'system' WHERE id = ?", id);
        log.info("已清理空目录菜单: {}", menuKey);
    }
    
    /**
     * 菜单默认图标（menu_key → antd 图标组件名）。
     * <p>
     * 与前端 src/components/Sidebar.tsx 的 keyToIcon 同源, 由 scripts/check-menu-consistency.mjs
     * 在 CI 校验两端不漂移; 前端 keyToIcon 仅作为 DB icon 缺失时的兜底。
     */
    private static final Map<String, String> MENU_ICON_DEFAULTS = Map.ofEntries(
            Map.entry("account-balance", "AccountBookOutlined"),
            Map.entry("ad-sales", "ShoppingFilled"),
            Map.entry("ai-access-request", "KeyOutlined"),
            Map.entry("ai-auth-manage", "SafetyCertificateOutlined"),
            Map.entry("ai-conversation-audit", "AuditOutlined"),
            Map.entry("ai-dept-model-auth", "ApartmentOutlined"),
            Map.entry("ai-dept-quota", "AccountBookOutlined"),
            Map.entry("ai-emp-model-auth", "TeamOutlined"),
            Map.entry("ai-emp-permission", "UnlockOutlined"),
            Map.entry("ai-emp-quota", "MoneyCollectOutlined"),
            Map.entry("ai-energy-billing", "ThunderboltOutlined"),
            Map.entry("ai-mcp-service", "BlockOutlined"),
            Map.entry("ai-model-list", "AppstoreOutlined"),
            Map.entry("ai-model-provider", "CloudServerOutlined"),
            Map.entry("ai-models", "DesktopOutlined"),
            Map.entry("ai-operation-auth", "ToolOutlined"),
            Map.entry("ai-quota-manage", "DollarOutlined"),
            Map.entry("ai_energy_detail", "FileSearchOutlined"),
            Map.entry("ai_usage_stats", "LineChartOutlined"),
            Map.entry("algorithm-simulation", "DeploymentUnitOutlined"),
            Map.entry("approval", "CheckCircleOutlined"),
            Map.entry("approval-center", "AuditOutlined"),
            Map.entry("asset-basic", "ControlOutlined"),
            Map.entry("asset-dashboard", "DashboardOutlined"),
            Map.entry("asset-flow-ops", "SwapOutlined"),
            Map.entry("asset-inbound", "ImportOutlined"),
            Map.entry("asset-management", "InboxOutlined"),
            Map.entry("eam-procurement", "ShoppingCartOutlined"),
            Map.entry("batch-query", "SearchOutlined"),
            Map.entry("channel-strategy", "ThunderboltOutlined"),
            Map.entry("consume-risk", "SafetyCertificateOutlined"),
            Map.entry("consumable-alert", "AlertOutlined"),
            Map.entry("consumable-claim", "UserAddOutlined"),
            Map.entry("consumable-dashboard", "DashboardOutlined"),
            Map.entry("consumable-item", "ProfileOutlined"),
            Map.entry("consumable-ops", "GoldOutlined"),
            Map.entry("consumable-stock", "DatabaseOutlined"),
            Map.entry("data-permission", "DatabaseOutlined"),
            Map.entry("debt-reconcile", "CheckCircleOutlined"),
            Map.entry("detail-query", "FileSearchOutlined"),
            Map.entry("employee-management", "UserOutlined"),
            Map.entry("ess-center", "UserSwitchOutlined"),
            Map.entry("ess-leave", "FieldTimeOutlined"),
            Map.entry("ess-profile", "FolderOpenOutlined"),
            Map.entry("ess-requests", "FormOutlined"),
            Map.entry("hr-certificate", "PrinterOutlined"),
            Map.entry("ess-certificate", "FileProtectOutlined"),
            Map.entry("hr-dict", "DatabaseOutlined"),
            Map.entry("contract-ledger", "ProfileOutlined"),
            Map.entry("finance", "MoneyCollectOutlined"),
            Map.entry("flash-sale-price", "MoneyCollectOutlined"),
            Map.entry("flash-sale-stats", "BarChartOutlined"),
            Map.entry("function-permission", "AppstoreOutlined"),
            Map.entry("gift-consume-detail", "FileTextOutlined"),
            Map.entry("gift-exclusive", "StarOutlined"),
            Map.entry("gift-detail", "RedEnvelopeOutlined"),
            Map.entry("gift-manage", "GiftOutlined"),
            Map.entry("global-config", "GlobalOutlined"),
            // 配置发布：图标取版本分支语义；已核对 search 系统 14 叶未用过 BranchesOutlined，满足同系统图标唯一
            Map.entry("config-release", "BranchesOutlined"),
            Map.entry("group-purchase-dashboard", "DashboardOutlined"),
            Map.entry("hint-config", "FontSizeOutlined"),
            Map.entry("hint-report", "LineChartOutlined"),
            Map.entry("hint-verify", "FontSizeOutlined"),
            Map.entry("home", "HomeOutlined"),
            Map.entry("hot-search-config", "FireOutlined"),
            Map.entry("hot-search-library", "FireOutlined"),
            Map.entry("hot-search-report", "LineChartOutlined"),
            Map.entry("hot-search-verify", "FireOutlined"),
            Map.entry("hr", "TeamOutlined"),
            Map.entry("hr-profile", "FolderOutlined"),
            Map.entry("hr-lifecycle", "PartitionOutlined"),
            Map.entry("hr-config", "ControlOutlined"),
            Map.entry("hr-onboarding", "UserAddOutlined"),
            Map.entry("hr-regularization", "CheckCircleOutlined"),
            Map.entry("hr-transfer", "SwapOutlined"),
            Map.entry("hr-dimission", "UserDeleteOutlined"),
            Map.entry("hr-leave", "CalendarOutlined"),
            Map.entry("hr-leave-quota", "HourglassOutlined"),
            Map.entry("i18n-center", "TranslationOutlined"),
            Map.entry("i18n-dashboard", "DashboardOutlined"),
            Map.entry("i18n-import-export", "ImportOutlined"),
            Map.entry("i18n-language", "GlobalOutlined"),
            Map.entry("i18n-mt-engine", "ToolOutlined"),
            Map.entry("login-log", "ScheduleOutlined"),
            Map.entry("menu-config", "MenuOutlined"),
            Map.entry("merchant-group-root", "ApartmentOutlined"),
            Map.entry("merchant-staff-root", "TeamOutlined"),
            Map.entry("merchant-employee-account", "UserOutlined"),
            Map.entry("merchant-settle-list", "SolutionOutlined"),
            Map.entry("merchant-unsettled-list", "ClockCircleOutlined"),
            Map.entry("merchant-feedback-list", "CommentOutlined"),
            Map.entry("merchant-group-list", "ClusterOutlined"),
            Map.entry("merchant-role-list", "TeamOutlined"),
            Map.entry("store-info-list", "DatabaseOutlined"),
            Map.entry("brand-list", "TrademarkOutlined"),
            // 商家中台批次2/3/4：三个业务垂直系统的菜单图标（同系统内不重复）
            Map.entry("delivery-root", "ShoppingFilled"),
            Map.entry("delivery-store-list", "ShopOutlined"),
            Map.entry("delivery-store-mgmt", "HomeOutlined"),
            Map.entry("delivery-product-mgmt", "ShoppingOutlined"),
            Map.entry("delivery-order-center", "CarryOutOutlined"),
            Map.entry("groupbuy-store-mgmt", "HomeOutlined"),
            Map.entry("groupbuy-product-mgmt", "ShoppingOutlined"),
            Map.entry("groupbuy-order-center", "CarryOutOutlined"),
            Map.entry("supermarket-store-mgmt", "HomeOutlined"),
            Map.entry("supermarket-product-mgmt", "ShoppingOutlined"),
            Map.entry("supermarket-order-center", "CarryOutOutlined"),
            Map.entry("delivery-store-category", "AppstoreOutlined"),
            Map.entry("delivery-product-list", "ProfileOutlined"),
            Map.entry("delivery-product-category", "FolderOutlined"),
            Map.entry("delivery-product-tag", "TagsOutlined"),
            Map.entry("delivery-product-param", "SlidersOutlined"),
            Map.entry("delivery-order-list", "OrderedListOutlined"),
            Map.entry("delivery-refund-order", "ReconciliationOutlined"),
            Map.entry("delivery-refund-reason", "FileDoneOutlined"),
            Map.entry("contract-list", "FileTextOutlined"),
            Map.entry("merchant-promotion-diagnose", "MedicineBoxOutlined"),
            Map.entry("merchant-reconcile", "AuditOutlined"),
            Map.entry("merchant-score-insight", "TrophyOutlined"),
            Map.entry("billing-territory-config", "GlobalOutlined"),
            Map.entry("merchant_group", "ShopOutlined"),
            Map.entry("merchant_promotion", "CrownOutlined"),
            Map.entry("notification-config", "BellOutlined"),
            Map.entry("org-center", "ApartmentOutlined"),
            Map.entry("org-structure", "ClusterOutlined"),
            Map.entry("permission", "LockOutlined"),
            Map.entry("position-management", "IdcardOutlined"),
            Map.entry("promotion", "WalletOutlined"),
            Map.entry("promotion-algorithm", "AppstoreOutlined"),
            Map.entry("promotion-dashboard", "PieChartOutlined"),
            Map.entry("promotion-report-compare", "PieChartOutlined"),
            Map.entry("promotion-report-group", "BarChartOutlined"),
            Map.entry("promotion-report-order", "LineChartOutlined"),
            Map.entry("promotion-report-overview", "DashboardOutlined"),
            Map.entry("promotion-sales-group", "ThunderboltOutlined"),
            Map.entry("promotion-sales-config", "ShoppingFilled"),
            Map.entry("promotion-sales-insights", "FundOutlined"),
            Map.entry("promotion-sales-gift", "GiftOutlined"),
            Map.entry("promotion-slot-config", "ColumnHeightOutlined"),
            Map.entry("promotion-waterfall", "WalletOutlined"),
            Map.entry("promotion-word-library", "ReadOutlined"),
            Map.entry("promotion_tool", "ThunderboltOutlined"),
            Map.entry("purchase-order", "FileDoneOutlined"),
            Map.entry("report", "BarChartOutlined"),
            Map.entry("role-management", "SolutionOutlined"),
            Map.entry("rule-config", "SwapOutlined"),
            Map.entry("rule-center", "ApartmentOutlined"),
            Map.entry("rule-ad-sales", "ShoppingCartOutlined"),
            Map.entry("rule-gift", "GiftOutlined"),
            Map.entry("rule-security", "SafetyCertificateOutlined"),
            Map.entry("rule-algorithm", "ControlOutlined"),
            Map.entry("rule-seq", "OrderedListOutlined"),
            Map.entry("rule-meal-slot", "ClockCircleOutlined"),
            Map.entry("search", "SearchOutlined"),
            Map.entry("search-config-new", "SettingOutlined"),
            Map.entry("search-guide", "AimOutlined"),
            Map.entry("search-library", "ReadOutlined"),
            Map.entry("search-verify", "SearchOutlined"),
            Map.entry("search-verify-group", "SafetyCertificateOutlined"),
            Map.entry("search-weight-config", "ColumnHeightOutlined"),
            Map.entry("stop-words", "StopOutlined"),
            Map.entry("store-list", "ShopOutlined"),
            Map.entry("synonym-config", "SwapOutlined"),
            Map.entry("system-config", "SettingOutlined"),
            Map.entry("traffic-sandbox", "ExperimentOutlined"),
            Map.entry("translation-manage", "TranslationOutlined"),
            Map.entry("version-history", "HistoryOutlined"),
            Map.entry("waterfall-simulation", "NodeIndexOutlined"),
            Map.entry("word-segmentation", "ScissorOutlined"),
            Map.entry("writeoff-reconcile", "AuditOutlined"),
            Map.entry("asset-handover", "TeamOutlined"),
            Map.entry("asset-list", "AppstoreOutlined"),
            Map.entry("param-library", "DatabaseOutlined")
    );
    
    /**
     * 确保 admin 角色持有全部种子菜单权限（幂等）。
     * 使用 ON DUPLICATE KEY UPDATE + CASE 仅回填 actions 为空的旧授权，
     * 不覆盖已有的非空 actions（保留角色管理页面的自定义配置）。
     * actions 为空会导致功能角色登录（非 sys_user.role=admin）的用户菜单不可见/不可进。
     */
    private void ensureAdminMenuGrants(Map<String, String[]> menus) {
        Long adminRoleId = jdbcTemplate.queryForObject(
                "SELECT id FROM sys_role WHERE code = 'admin' LIMIT 1", Long.class);
        if (adminRoleId == null) {
            return;
        }
        String defaultActions = "[\"view\",\"create\",\"edit\",\"delete\",\"export\"]";
        for (String menuKey : menus.keySet()) {
            Long menuId = queryMenuIdByKey(menuKey);
            if (menuId == null) {
                continue;
            }
            jdbcTemplate.update(
                    "INSERT INTO sys_role_menu (role_id, menu_id, actions) VALUES (?, ?, ?) "
                            + "ON DUPLICATE KEY UPDATE actions = CASE "
                            + "WHEN actions IS NULL OR actions = '' OR actions = '[]' THEN VALUES(actions) "
                            + "ELSE actions END",
                    adminRoleId, menuId, defaultActions);
        }
    }

    /** 根据 menu_key 查询菜单ID (不存在返回 null) */
    private Long queryMenuIdByKey(String menuKey) {
        List<Long> ids = jdbcTemplate.queryForList(
                "SELECT id FROM sys_menu WHERE menu_key = ? AND deleted = 0 LIMIT 1",
                Long.class, menuKey);
        return ids.isEmpty() ? null : ids.get(0);
    }

    /** 根据 menu_key 查询菜单名称 (不存在返回 null) */
    private String queryMenuNameByKey(String menuKey) {
        List<String> names = jdbcTemplate.queryForList(
                "SELECT name FROM sys_menu WHERE menu_key = ? AND deleted = 0 LIMIT 1",
                String.class, menuKey);
        return names.isEmpty() ? null : names.get(0);
    }

    /**
     * 确保所有部门拥有 ad-sales 菜单权限，并授权全量商家数据范围。
     * <p>
     * "活"逻辑: 新增部门/新增商家集团时需自动补齐授权, 每次启动执行;
     * 已改为集合式单条 SQL, 无新增数据时仅 3 条查询开销。
     */
    private void ensureDeptAdSalesPermission() {
        String actions = "[\"view\",\"create\",\"edit\",\"export\"]";
        // 1) 菜单权限: 为所有有效部门补齐 ad-sales 菜单授权 (单条集合 SQL 替代逐部门循环)
        Long menuId = queryMenuIdByKey("ad-sales");
        if (menuId != null) {
            jdbcTemplate.update(
                    "INSERT INTO sys_department_menu (dept_id, menu_id, actions) "
                            + "SELECT d.id, ?, ? FROM sys_department d WHERE d.deleted = 0 AND d.status = 1 "
                            + "ON DUPLICATE KEY UPDATE actions = VALUES(actions)",
                    menuId, actions);
        }
        // 2) 数据范围授权: 部门 × 商家集团 全量补齐 (单条集合 SQL 替代双层循环, 幂等)
        int inserted = jdbcTemplate.update(
                "INSERT IGNORE INTO sys_data_authorization (target_type, target_id, group_code, status, deleted) "
                        + "SELECT 'department', d.id, g.group_code, 1, 0 "
                        + "FROM sys_department d "
                        + "CROSS JOIN (SELECT DISTINCT group_code FROM biz_merchant_group "
                        + "WHERE deleted = 0 AND group_code IS NOT NULL AND group_code != '') g "
                        + "WHERE d.deleted = 0 AND d.status = 1");
        if (inserted > 0) {
            log.info("已补充 {} 条部门-商家集团数据授权记录", inserted);
        }
    }

    /**
     * OA 中心表自动创建 (108_oa_process.sql 等效, 幂等)
     * 包含 biz_oa_process, biz_oa_request, biz_oa_approval_task 共 3 张表
     * 以及流程类型种子数据和编号规则
     */
    private void migrateOaTables() {
        // 先建流程配置表：本方法会向 biz_workflow_config 写 oa_general/ai_access 种子，
        // 而历史建表代码在未排序的 BizDataInitializer 中，空库会晚于本方法执行。
        ensureWorkflowConfigTable();
        // 1. 流程定义表
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS biz_oa_process ("
            + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID',"
            + "process_code VARCHAR(32) NOT NULL COMMENT '流程编码',"
            + "process_name VARCHAR(64) NOT NULL COMMENT '流程名称',"
            + "category VARCHAR(32) NOT NULL DEFAULT 'general' COMMENT '分类: office/finance/hr/general',"
            + "icon VARCHAR(64) DEFAULT NULL COMMENT '图标标识',"
            + "description VARCHAR(200) DEFAULT NULL COMMENT '流程说明',"
            + "workflow_type VARCHAR(32) DEFAULT NULL COMMENT '关联 biz_workflow_config.flow_type',"
            + "form_schema TEXT DEFAULT NULL COMMENT '表单字段定义JSON',"
            + "sort_order INT NOT NULL DEFAULT 0 COMMENT '排序',"
            + "status TINYINT NOT NULL DEFAULT 1 COMMENT '1=启用 0=停用',"
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',"
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',"
            + "UNIQUE KEY uk_oa_process_code (process_code)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='OA流程定义表'");

        // 2. 流程实例表（统一存储所有审批数据：财务/赠送/AI/OA）
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS biz_oa_request ("
            + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID',"
            + "flow_no VARCHAR(32) NOT NULL COMMENT '流程编号',"
            + "process_code VARCHAR(32) NOT NULL COMMENT '关联流程定义编码',"
            + "title VARCHAR(200) NOT NULL COMMENT '流程标题',"
            + "form_data TEXT DEFAULT NULL COMMENT '表单数据JSON',"
            + "applicant VARCHAR(64) NOT NULL COMMENT '申请人',"
            + "flow_status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT 'pending/approved/rejected/cancelled',"
            + "current_node_name VARCHAR(64) DEFAULT NULL COMMENT '当前待审节点名称',"
            + "current_approver VARCHAR(64) DEFAULT NULL COMMENT '当前审批人',"
            + "reject_reason VARCHAR(500) DEFAULT NULL COMMENT '驳回理由',"
            + "apply_time DATETIME DEFAULT NULL COMMENT '申请时间',"
            + "complete_time DATETIME DEFAULT NULL COMMENT '完成时间',"
            + "cancel_time DATETIME DEFAULT NULL COMMENT '撤销时间',"
            // 审批中心专用字段
            + "group_id VARCHAR(32) DEFAULT NULL COMMENT '集团ID',"
            + "group_name VARCHAR(64) DEFAULT NULL COMMENT '集团名称',"
            + "brand VARCHAR(16) DEFAULT NULL COMMENT '品牌: 1=闪蜂 2=mFood',"
            + "biz_approver VARCHAR(64) DEFAULT NULL COMMENT '业务主管-审批人',"
            + "biz_approve_time DATETIME DEFAULT NULL COMMENT '业务主管-审批时间',"
            + "biz_approve_status VARCHAR(16) DEFAULT NULL COMMENT '业务主管-审批状态: pending/approved/rejected',"
            + "ops_approver VARCHAR(64) DEFAULT NULL COMMENT '运营主管-审批人',"
            + "ops_approve_time DATETIME DEFAULT NULL COMMENT '运营主管-审批时间',"
            + "ops_approve_status VARCHAR(16) DEFAULT NULL COMMENT '运营主管-审批状态: pending/approved/rejected',"
            + "fin_approver VARCHAR(64) DEFAULT NULL COMMENT '财务主管-审批人',"
            + "fin_approve_time DATETIME DEFAULT NULL COMMENT '财务主管-审批时间',"
            + "fin_approve_status VARCHAR(16) DEFAULT NULL COMMENT '财务主管-审批状态: pending/approved/rejected',"
            + "deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除',"
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',"
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',"
            + "UNIQUE KEY uk_oa_request_flow_no (flow_no),"
            + "KEY idx_oa_request_applicant (applicant),"
            + "KEY idx_oa_request_status (flow_status),"
            + "KEY idx_oa_request_process (process_code),"
            + "KEY idx_oa_request_group (group_id)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='OA流程实例表（统一审批数据）'");

        // 2.1 为已存在的 biz_oa_request 表补列（幂等：忽略已存在的列）
        addColumnIfNotExists("biz_oa_request", "current_approver", "VARCHAR(64) DEFAULT NULL COMMENT '当前审批人' AFTER current_node_name");
        addColumnIfNotExists("biz_oa_request", "group_id", "VARCHAR(32) DEFAULT NULL COMMENT '集团ID' AFTER cancel_time");
        addColumnIfNotExists("biz_oa_request", "group_name", "VARCHAR(64) DEFAULT NULL COMMENT '集团名称' AFTER group_id");
        addColumnIfNotExists("biz_oa_request", "brand", "VARCHAR(16) DEFAULT NULL COMMENT '品牌: 1=闪蜂 2=mFood' AFTER group_name");
        addColumnIfNotExists("biz_oa_request", "biz_approver", "VARCHAR(64) DEFAULT NULL COMMENT '业务主管-审批人' AFTER brand");
        addColumnIfNotExists("biz_oa_request", "biz_approve_time", "DATETIME DEFAULT NULL COMMENT '业务主管-审批时间' AFTER biz_approver");
        addColumnIfNotExists("biz_oa_request", "biz_approve_status", "VARCHAR(16) DEFAULT NULL COMMENT '业务主管-审批状态' AFTER biz_approve_time");
        addColumnIfNotExists("biz_oa_request", "ops_approver", "VARCHAR(64) DEFAULT NULL COMMENT '运营主管-审批人' AFTER biz_approve_status");
        addColumnIfNotExists("biz_oa_request", "ops_approve_time", "DATETIME DEFAULT NULL COMMENT '运营主管-审批时间' AFTER ops_approver");
        addColumnIfNotExists("biz_oa_request", "ops_approve_status", "VARCHAR(16) DEFAULT NULL COMMENT '运营主管-审批状态' AFTER ops_approve_time");
        addColumnIfNotExists("biz_oa_request", "fin_approver", "VARCHAR(64) DEFAULT NULL COMMENT '财务主管-审批人' AFTER ops_approve_status");
        addColumnIfNotExists("biz_oa_request", "fin_approve_time", "DATETIME DEFAULT NULL COMMENT '财务主管-审批时间' AFTER fin_approver");
        addColumnIfNotExists("biz_oa_request", "fin_approve_status", "VARCHAR(16) DEFAULT NULL COMMENT '财务主管-审批状态' AFTER fin_approve_time");

        // 3. 审批任务表
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS biz_oa_approval_task ("
            + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID',"
            + "request_id BIGINT NOT NULL COMMENT '关联流程实例ID',"
            + "node_name VARCHAR(64) NOT NULL COMMENT '审批节点名称',"
            + "sort_order INT NOT NULL DEFAULT 0 COMMENT '节点顺序',"
            + "approval_rule VARCHAR(16) NOT NULL DEFAULT 'any' COMMENT 'any=或签 / all=会签',"
            + "approver VARCHAR(64) DEFAULT NULL COMMENT '审批人',"
            + "task_status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT 'pending/approved/rejected',"
            + "approve_time DATETIME DEFAULT NULL COMMENT '审批时间',"
            + "comment VARCHAR(500) DEFAULT NULL COMMENT '审批意见',"
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',"
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',"
            + "KEY idx_oa_task_request (request_id),"
            + "KEY idx_oa_task_approver (approver),"
            + "KEY idx_oa_task_status (task_status)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='OA审批任务表'");

        // 4. 种子数据：流程类型
        jdbcTemplate.update(
            "INSERT IGNORE INTO biz_oa_process (process_code, process_name, category, icon, description, workflow_type, sort_order, status) VALUES "
            + "('oa_leave', '請假申請', 'hr', 'CalendarOutlined', '員工請假申請流程', 'oa_general', 1, 1), "
            + "('oa_reimburse', '報銷申請', 'finance', 'DollarOutlined', '費用報銷申請流程', 'oa_general', 2, 1), "
            + "('oa_purchase', '採購申請', 'finance', 'ShoppingCartOutlined', '辦公物資採購申請流程', 'oa_general', 3, 1), "
            + "('oa_seal', '用章申請', 'office', 'AuditOutlined', '公章使用申請流程', 'oa_general', 4, 1), "
            + "('oa_general', '通用審批', 'general', 'FormOutlined', '通用審批流程，適用於一般事項', 'oa_general', 5, 1), "
            + "('ai_access', 'AI使用申請', 'general', 'RobotOutlined', 'AI模型權限與額度申請流程', 'ai_access', 6, 1)");

        // 5. 流程配置：OA通用审批流程
        jdbcTemplate.update(
            "INSERT IGNORE INTO biz_workflow_config (flow_type, flow_name, approval_enabled, description) "
            + "VALUES ('oa_general', 'OA通用審批', 1, 'OA中心通用審批流程，默認一級審批')");

        // 5.1 流程配置：AI使用申请流程
        jdbcTemplate.update(
            "INSERT IGNORE INTO biz_workflow_config (flow_type, flow_name, approval_enabled, description) "
            + "VALUES ('ai_access', 'AI使用申請審批', 1, 'AI模型權限與額度申請審批流程')");

        // 6. 编号规则：OA流程编号
        ensureBizSeqRuleTable();
        jdbcTemplate.update(
            "INSERT IGNORE INTO sys_biz_seq_rule (rule_key, rule_name, biz_menu, prefix, date_format, seq_length, seq_start, remark) "
            + "VALUES ('oa_request', 'OA流程編號', 'OA中心', 'OA', 'YYYYMMDD', 4, 1, '{prefix} + YYYYMMDD + {n}位自增序號')");

        log.info("OA中心表及种子数据已就绪");
    }

    /** 幂等建编号规则表；历史库已存在时跳过，列由后续增量迁移补齐。 */
    private void ensureBizSeqRuleTable() {
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS sys_biz_seq_rule ("
            + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
            + "rule_key VARCHAR(64) NOT NULL COMMENT '规则唯一标识（与前端 key 一致）', "
            + "rule_name VARCHAR(64) NOT NULL COMMENT '业务类型名称', "
            + "biz_menu VARCHAR(64) NULL COMMENT '所属菜单', "
            + "prefix VARCHAR(16) NOT NULL COMMENT '编号前缀', "
            + "date_format VARCHAR(16) NOT NULL DEFAULT '' COMMENT '日期格式: YYYYMMDD / YYMM / 空=无日期维度', "
            + "seq_length INT NOT NULL DEFAULT 4 COMMENT '自增序号位数', "
            + "seq_start INT NOT NULL DEFAULT 0 COMMENT '序号起始: 0=从0000起 1=从0001起', "
            + "remark VARCHAR(255) NULL COMMENT '备注', "
            + "status TINYINT NOT NULL DEFAULT 1 COMMENT '状态: 1=启用 0=停用', "
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
            + "UNIQUE KEY uk_seq_rule_key (rule_key), "
            + "UNIQUE KEY uk_seq_rule_prefix (prefix)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='编号生成规则配置表'");
    }

    /** 幂等建流程配置表；历史库已存在时跳过，列由后续增量迁移补齐。 */
    private void ensureWorkflowConfigTable() {
        jdbcTemplate.execute(
            "CREATE TABLE IF NOT EXISTS biz_workflow_config ("
            + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID',"
            + "flow_type VARCHAR(32) NOT NULL UNIQUE COMMENT '流程类型标识: recharge/deduct/transfer/merge/gift',"
            + "flow_name VARCHAR(64) NOT NULL COMMENT '流程展示名称',"
            + "approval_enabled TINYINT NOT NULL DEFAULT 1 COMMENT '审批开关: 1=启用审批, 0=停用(直接执行)',"
            + "description VARCHAR(200) DEFAULT NULL COMMENT '流程说明',"
            + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '最后更新人',"
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',"
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',"
            + "UNIQUE KEY uk_workflow_flow_type (flow_type)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='流程配置表'");
    }

    /**
     * v31: 补充 ai_access 流程类型到 biz_oa_process 和 biz_workflow_config
     * （之前 migrateOaTables 已执行过，无法重跑，故独立迁移）
     */
    private void seedAiAccessProcessType() {
        jdbcTemplate.update(
            "INSERT IGNORE INTO biz_oa_process (process_code, process_name, category, icon, description, workflow_type, sort_order, status) "
            + "VALUES ('ai_access', 'AI使用申請', 'general', 'RobotOutlined', 'AI模型權限與額度申請流程', 'ai_access', 6, 1)");
        jdbcTemplate.update(
            "INSERT IGNORE INTO biz_workflow_config (flow_type, flow_name, approval_enabled, description) "
            + "VALUES ('ai_access', 'AI使用申請審批', 1, 'AI模型權限與額度申請審批流程')");
        log.info("已补充 ai_access 流程类型种子数据");
    }

    /**
     * 幂等补列：若表不存在该列则执行 ALTER TABLE ADD COLUMN
     */
    private void addColumnIfNotExists(String table, String column, String columnDef) {
        try {
            // 查询列是否存在
            var rs = jdbcTemplate.queryForList(
                "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
                table, column);
            if (rs.isEmpty()) {
                jdbcTemplate.execute("ALTER TABLE " + table + " ADD COLUMN " + column + " " + columnDef);
                log.info("已为表 {} 添加列 {}", table, column);
            }
        } catch (Exception e) {
            log.warn("补列 {} 失败: {}", column, e.getMessage());
        }
    }

    /** 若密码非合法 BCrypt 值(如 SQL 占位符), 则重置为默认密码的加密值 */
    private void resetPasswordIfNeeded(String username, String rawPassword) {
        SysUser user = sysUserMapper.selectOne(
                new LambdaQueryWrapper<SysUser>().eq(SysUser::getUsername, username));
        if (user == null) {
            return;
        }
        if (!isValidBcrypt(user.getPassword())) {
            user.setPassword(passwordEncoder.encode(rawPassword));
            sysUserMapper.updateById(user);
            log.info("已初始化用户 [{}] 的默认密码", username);
        }
    }

    /**
     * 迁移旧表数据到统一 OA 表
     * 将 biz_fin_approval 数据复制到 biz_oa_request
     */
    private void migrateOaData() {
        try {
            // 检查 biz_fin_approval 表是否存在
            var tableCheck = jdbcTemplate.queryForList(
                "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'biz_fin_approval'");
            if (tableCheck.isEmpty()) {
                log.info("biz_fin_approval 表不存在，跳过数据迁移");
                return;
            }

            // 检查是否已有数据（幂等）
            var count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_oa_request WHERE process_code IN ('recharge', 'transfer', 'deduct', 'merge')",
                Long.class);
            if (count != null && count > 0) {
                log.info("biz_oa_request 已有财务审批数据，跳过迁移");
                return;
            }

            // 迁移 biz_fin_approval 数据
            String insertSql = "INSERT INTO biz_oa_request (" +
                "flow_no, process_code, title, applicant, flow_status, " +
                "current_node_name, current_approver, reject_reason, " +
                "apply_time, complete_time, cancel_time, " +
                "group_id, group_name, brand, " +
                "biz_approver, biz_approve_time, biz_approve_status, " +
                "ops_approver, ops_approve_time, ops_approve_status, " +
                "fin_approver, fin_approve_time, fin_approve_status, " +
                "form_data, created_at, updated_at) " +
                "SELECT " +
                "flow_no, approval_type, " +
                "CONCAT(CASE approval_type " +
                "  WHEN 'recharge' THEN '充值申請' " +
                "  WHEN 'transfer' THEN '轉賬申請' " +
                "  WHEN 'deduct' THEN '扣款申請' " +
                "  WHEN 'merge' THEN '合併申請' " +
                "  ELSE approval_type END, ' ', applicant, ' ', DATE_FORMAT(apply_time, '%Y-%m-%d')), " +
                "applicant, flow_status, " +
                "CASE WHEN flow_status = 'pending' THEN " +
                "  CASE WHEN biz_approve_status = 'pending' THEN 'business' " +
                "       WHEN ops_approve_status = 'pending' THEN 'operation' " +
                "       ELSE 'finance' END " +
                "ELSE NULL END, " +
                "CASE WHEN flow_status = 'pending' THEN " +
                "  CASE WHEN biz_approve_status = 'pending' THEN biz_approver " +
                "       WHEN ops_approve_status = 'pending' THEN ops_approver " +
                "       ELSE fin_approver END " +
                "ELSE NULL END, " +
                "reject_reason, " +
                "apply_time, " +
                "CASE WHEN flow_status = 'approved' THEN COALESCE(fin_approve_time, ops_approve_time, biz_approve_time) ELSE NULL END, " +
                "CASE WHEN flow_status = 'cancelled' THEN NOW() ELSE NULL END, " +
                "group_code, group_name, brand, " +
                "biz_approver, biz_approve_time, biz_approve_status, " +
                "ops_approver, ops_approve_time, ops_approve_status, " +
                "fin_approver, fin_approve_time, fin_approve_status, " +
                "extra, created_at, updated_at " +
                "FROM biz_fin_approval WHERE deleted = 0";

            int rows = jdbcTemplate.update(insertSql);
            log.info("已从 biz_fin_approval 迁移 {} 条数据到 biz_oa_request", rows);

        } catch (Exception e) {
            log.warn("OA数据迁移失败: {}", e.getMessage());
        }
    }


    /**
     * 修复已迁移的 biz_oa_request 数据：从 biz_fin_approval 重新同步所有字段
     * 解决因列不存在导致的部分字段为空的问题
     */
    private void fixMigratedOaData() {
        try {
            var tableCheck = jdbcTemplate.queryForList(
                "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'biz_fin_approval'");
            if (tableCheck.isEmpty()) {
                log.info("biz_fin_approval 表不存在，跳过修复迁移");
                return;
            }

            String updateSql = "UPDATE biz_oa_request o " +
                "INNER JOIN biz_fin_approval f ON o.flow_no = f.flow_no " +
                "SET o.group_id = f.group_code, " +
                "    o.group_name = f.group_name, " +
                "    o.brand = f.brand, " +
                "    o.biz_approver = f.biz_approver, " +
                "    o.biz_approve_time = f.biz_approve_time, " +
                "    o.biz_approve_status = f.biz_approve_status, " +
                "    o.ops_approver = f.ops_approver, " +
                "    o.ops_approve_time = f.ops_approve_time, " +
                "    o.ops_approve_status = f.ops_approve_status, " +
                "    o.fin_approver = f.fin_approver, " +
                "    o.fin_approve_time = f.fin_approve_time, " +
                "    o.fin_approve_status = f.fin_approve_status, " +
                "    o.reject_reason = f.reject_reason, " +
                "    o.current_node_name = CASE WHEN f.flow_status = 'pending' THEN " +
                "        CASE WHEN f.biz_approve_status = 'pending' THEN '業務主管審批' " +
                "             WHEN f.ops_approve_status = 'pending' THEN '運營主管審批' " +
                "             ELSE '財務主管審批' END " +
                "        ELSE NULL END, " +
                "    o.current_approver = CASE WHEN f.flow_status = 'pending' THEN " +
                "        CASE WHEN f.biz_approve_status = 'pending' THEN f.biz_approver " +
                "             WHEN f.ops_approve_status = 'pending' THEN f.ops_approver " +
                "             ELSE f.fin_approver END " +
                "        ELSE NULL END " +
                "WHERE o.process_code IN ('recharge', 'transfer', 'deduct', 'merge')";

            int rows = jdbcTemplate.update(updateSql);
            log.info("已修复 biz_oa_request 中 {} 条财务审批记录的字段", rows);
        } catch (Exception e) {
            log.warn("修复迁移数据失败: {}", e.getMessage());
        }
    }

    /**
     * 修复 AI 申请记录的 current_node_name 和 current_approver
     * 从 biz_workflow_config 读取节点配置和路由规则，更新 biz_oa_request
     */
    private void fixAiAccessOaData() {
        try {
            // 先确保 biz_workflow_config 表有 nodes_config 和 routing_rules 列
            addColumnIfNotExists("biz_workflow_config", "nodes_config", "TEXT DEFAULT NULL COMMENT '审批节点配置JSON' AFTER description");
            addColumnIfNotExists("biz_workflow_config", "routing_rules", "TEXT DEFAULT NULL COMMENT '路由规则JSON' AFTER nodes_config");

            // 读取 AI 申请的流程配置
            var configList = jdbcTemplate.queryForList(
                "SELECT nodes_config, routing_rules FROM biz_workflow_config WHERE flow_type = 'ai_access'");
            if (configList.isEmpty()) {
                log.info("biz_workflow_config 中无 ai_access 配置，跳过修复");
                return;
            }
            var config = configList.get(0);
            String nodesConfigJson = (String) config.get("nodes_config");
            String routingRulesJson = (String) config.get("routing_rules");
            if (nodesConfigJson == null || routingRulesJson == null) {
                log.info("ai_access 流程配置缺少 nodes_config 或 routing_rules，跳过修复");
                return;
            }

            // 解析节点配置和路由规则
            List<Map<String, Object>> nodesConfig = JsonUtils.parseMapList(nodesConfigJson);
            List<Map<String, Object>> routingRules = JsonUtils.parseMapList(routingRulesJson);
            if (nodesConfig.isEmpty() || routingRules.isEmpty()) {
                log.info("ai_access 流程配置解析为空，跳过修复");
                return;
            }

            // 获取第一条路由规则（优先级最高）的激活节点
            Map<String, Object> firstRule = routingRules.get(0);
            @SuppressWarnings("unchecked")
            List<String> activatedNodeIds = (List<String>) firstRule.get("activatedNodeIds");
            if (activatedNodeIds == null || activatedNodeIds.isEmpty()) {
                log.info("ai_access 路由规则无激活节点，跳过修复");
                return;
            }

            // 找到第一个激活节点的名称和审批人
            String firstNodeId = activatedNodeIds.get(0);
            Map<String, Object> firstNode = nodesConfig.stream()
                .filter(n -> firstNodeId.equals(n.get("id")))
                .findFirst().orElse(null);
            if (firstNode == null) {
                log.info("ai_access 未找到节点配置 id={}, 跳过修复", firstNodeId);
                return;
            }

            String nodeName = (String) firstNode.get("name");
            // 解析审批人
            @SuppressWarnings("unchecked")
            Map<String, Object> approverConfig = (Map<String, Object>) firstNode.get("approverConfig");
            String approverName = "";
            if (approverConfig != null) {
                @SuppressWarnings("unchecked")
                Map<String, Object> defaultSetting = (Map<String, Object>) approverConfig.get("default");
                if (defaultSetting != null) {
                    @SuppressWarnings("unchecked")
                    List<String> approverIds = (List<String>) defaultSetting.get("approverIds");
                    if (approverIds != null && !approverIds.isEmpty()) {
                        // 查询审批人姓名
                        String placeholders = approverIds.stream().map(id -> "?").collect(java.util.stream.Collectors.joining(","));
                        var users = jdbcTemplate.queryForList(
                            "SELECT name FROM sys_user WHERE id IN (" + placeholders + ") AND deleted = 0",
                            approverIds.toArray());
                        approverName = users.stream()
                            .map(u -> (String) u.get("name"))
                            .filter(java.util.Objects::nonNull)
                            .collect(java.util.stream.Collectors.joining(","));
                    }
                }
            }

            // 更新 biz_oa_request 中 pending 状态的 AI 申请记录
            String updateSql = "UPDATE biz_oa_request SET current_node_name = ?, current_approver = ? " +
                "WHERE process_code = 'ai_access' AND flow_status = 'pending'";
            int rows = jdbcTemplate.update(updateSql, nodeName, approverName);
            log.info("已修复 biz_oa_request 中 {} 条 AI 申请记录的节点和审批人 (node={}, approver={})", rows, nodeName, approverName);
        } catch (Exception e) {
            log.warn("修复 AI 申请数据失败: {}", e.getMessage());
        }
    }

    /**
     * 恢复被 v23 清理逻辑误删的 asset-claim / asset-return 菜单
     * v24 中这两个菜单已重新定义为独立页面（领用管理 / 归还管理）
     */
    private void restoreEamClaimReturnMenus() {
        try {
            Long assetMgmtId = queryMenuIdByKey("asset-management");
            if (assetMgmtId == null) {
                log.info("物資管理父菜單不存在，跳過恢復 asset-claim/asset-return");
                return;
            }
            String[][] menusToRestore = {
                {"asset-claim",  "領用資產", "UserAddOutlined",  "9"},
                {"asset-return", "歸還資產", "RollbackOutlined", "11"},
            };
            int restored = 0;
            for (String[] menu : menusToRestore) {
                String menuKey = menu[0];
                String name = menu[1];
                String icon = menu[2];
                int sort = Integer.parseInt(menu[3]);
                // 先检查是否已存在（deleted=0）
                Long existing = queryMenuIdByKey(menuKey);
                if (existing != null) {
                    continue; // 已存在，跳过
                }
                // 检查是否有软删除的记录可以恢复
                List<Long> deletedIds = jdbcTemplate.queryForList(
                    "SELECT id FROM sys_menu WHERE menu_key = ? AND deleted = 1 LIMIT 1",
                    Long.class, menuKey);
                if (!deletedIds.isEmpty()) {
                    // 恢复软删除的记录
                    jdbcTemplate.update(
                        "UPDATE sys_menu SET deleted = 0, parent_id = ?, name = ?, icon = ?, sort_order = ?, status = 1, updated_by = 'system' WHERE id = ?",
                        assetMgmtId, name, icon, sort, deletedIds.get(0));
                    restored++;
                    log.info("恢復菜單: {} (id={})", menuKey, deletedIds.get(0));
                } else {
                    // 全新插入
                    jdbcTemplate.update(
                        "INSERT INTO sys_menu (parent_id, menu_key, name, icon, type, sort_order, actions, status, deleted) "
                            + "VALUES (?, ?, ?, ?, 2, ?, '[\"view\"]', 1, 0)",
                        assetMgmtId, menuKey, name, icon, sort);
                    restored++;
                    log.info("新建菜單: {}", menuKey);
                }
            }
            log.info("已恢復/新建 {} 個 EAM 菜單", restored);
        } catch (Exception e) {
            log.warn("恢復 EAM 菜單失敗: {}", e.getMessage());
        }
    }

    /**
     * 移除「统计报表」菜单（已与「资产看板」合并）
     */
    private void removeAssetReportMenu() {
        try {
            Long menuId = queryMenuIdByKey("asset-report");
            if (menuId == null) {
                log.info("asset-report 菜單不存在，跳過移除");
                return;
            }
            jdbcTemplate.update("DELETE FROM sys_role_menu WHERE menu_id = ?", menuId);
            jdbcTemplate.update("DELETE FROM sys_department_menu WHERE menu_id = ?", menuId);
            jdbcTemplate.update("UPDATE sys_menu SET deleted = 1, updated_by = 'system' WHERE id = ?", menuId);
            log.info("已移除「統計報表」菜單 (id={})", menuId);
        } catch (Exception e) {
            log.warn("移除統計報表菜單失敗: {}", e.getMessage());
        }
    }

    /**
     * 「资产流转」分组菜单改名为「资产管理」
     */
    private void renameAssetFlowOpsMenu() {
        try {
            Long menuId = queryMenuIdByKey("asset-flow-ops");
            if (menuId == null) {
                log.info("asset-flow-ops 菜單不存在，跳過改名");
                return;
            }
            jdbcTemplate.update("UPDATE sys_menu SET name = '資產管理', updated_by = 'system' WHERE id = ?", menuId);
            log.info("已將「資產流轉」改名為「資產管理」 (id={})", menuId);
        } catch (Exception e) {
            log.warn("改名資產流轉菜單失敗: {}", e.getMessage());
        }
    }

    /**
     * v26: 「领用管理」改名为「领用归还」（已废弃，v29 反向修正）
     */
    private void renameAssetClaimMenu() {
        // no-op: v29 已反向改名
    }

    /**
     * v29: 「领用归还」改名为「领用管理」
     */
    private void renameAssetClaimToManage() {
        try {
            Long menuId = queryMenuIdByKey("asset-claim");
            if (menuId == null) {
                log.info("asset-claim 菜單不存在，跳過改名");
                return;
            }
            jdbcTemplate.update("UPDATE sys_menu SET name = '領用管理', updated_by = 'system' WHERE id = ?", menuId);
            log.info("已將「領用歸還」改名為「領用管理」 (id={})", menuId);
        } catch (Exception e) {
            log.warn("改名領用管理菜單失敗: {}", e.getMessage());
        }
    }

    /**
     * v40: 基础配置子菜单重命名
     * 資產分類庫→分類庫、資產品牌產品庫→品牌產品庫、倉庫維護→倉庫管理
     */
    private void renameBasicConfigMenus() {
        String[][] renames = {
                {"asset-category", "分類庫",          "Category Library"},
                {"asset-model",    "品牌產品庫",        "Brand Product Library"},
                {"asset-location", "倉庫管理",        "Warehouse Management"},
        };
        try {
            for (String[] r : renames) {
                jdbcTemplate.update(
                        "UPDATE sys_menu SET name = ?, name_en = ?, updated_by = 'system' WHERE menu_key = ? AND deleted = 0 AND name != ?",
                        r[1], r[2], r[0], r[1]);
            }
            log.info("已重命名基礎配置子菜單（分類庫/品牌產品庫/倉庫管理）");
        } catch (Exception e) {
            log.warn("基礎配置子菜單重命名失敗: {}", e.getMessage());
        }
    }

    /**
     * v39: 资产流转五个三级菜单统一改名（已存在的数据库行需显式修正，seedSystemMenus 不覆盖已有名称）
     * 領用管理→領用資產、借用管理→借用資產、歸還管理→資產歸還、調撥管理→資產調撥、交接管理→資產交接
     */
    private void renameAssetFlowSubMenus() {
        String[][] renames = {
                {"asset-claim",         "領用資產"},
                {"asset-borrow",        "借用資產"},
                {"asset-return",        "資產歸還"},
                {"asset-transfer-list", "資產調撥"},
                {"asset-handover",      "資產交接"},
        };
        try {
            for (String[] r : renames) {
                jdbcTemplate.update(
                        "UPDATE sys_menu SET name = ?, updated_by = 'system' WHERE menu_key = ? AND deleted = 0 AND name != ?",
                        r[1], r[0], r[1]);
            }
            log.info("已統一資產流轉菜單名稱（領用資產/借用資產/資產歸還/資產調撥/資產交接）");
        } catch (Exception e) {
            log.warn("資產流轉菜單改名失敗: {}", e.getMessage());
        }
    }

    /**
     * 清理 merchant-order-manage 占位菜单（每次启动执行）。
     * 前端 keyToPath 有定义但种子数据遗漏，resolveMenuId 会自动创建 parent_id=NULL 的占位记录，
     * 导致菜单树出现孤儿节点。此方法确保占位记录被彻底清除。
     */
    private void cleanupMerchantOrderManagePlaceholder() {
        try {
            Long menuId = queryMenuIdByKey("merchant-order-manage");
            if (menuId == null) {
                return;
            }
            jdbcTemplate.update("DELETE FROM sys_role_menu WHERE menu_id = ?", menuId);
            jdbcTemplate.update("DELETE FROM sys_department_menu WHERE menu_id = ?", menuId);
            jdbcTemplate.update("DELETE FROM sys_menu WHERE id = ?", menuId);
            log.info("已清理 merchant-order-manage 占位菜单 (id={})", menuId);
        } catch (Exception e) {
            log.warn("清理 merchant-order-manage 占位菜单失败: {}", e.getMessage());
        }
    }

    /** 钉钉通知种子数据：sys_config 配置项 + mcp_tool 工具注册 */
    private void seedDingTalkNotification() {
        // sys_config 种子
        String[][] configs = {
                {"dingtalk_webhook_url", "", "钉钉自定义机器人 Webhook 地址"},
                {"dingtalk_secret", "", "钉钉自定义机器人加签密钥（SEC 开头）"},
                {"dingtalk_enabled", "false", "钉钉通知全局开关（true/false）"},
                {"dingtalk_at_mobiles", "", "钉钉通知默认 @手机号列表（逗号分隔）"},
        };
        for (String[] cfg : configs) {
            jdbcTemplate.update(
                    "INSERT IGNORE INTO sys_config (config_key, config_value, description) VALUES (?, ?, ?)",
                    cfg[0], cfg[1], cfg[2]);
        }
        // mcp_tool 种子
        Integer exists = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM mcp_tool WHERE tool_key = 'dingtalk_sender'", Integer.class);
        if (exists == null || exists == 0) {
            jdbcTemplate.update(
                    "INSERT INTO mcp_tool (tool_key, name, category, description, icon, version, risk_level, params_json, enabled, installed, source, transport, sort, deleted) "
                            + "VALUES ('dingtalk_sender', '釘釘通知', 'notify', "
                            + "'通過釘釘自定義機器人 Webhook 向群聊發送消息', "
                            + "'BellOutlined', '1.0.0', 'L3', "
                            + "'{\"type\":\"object\",\"properties\":{\"content\":{\"type\":\"string\",\"description\":\"消息內容\"},\"msgType\":{\"type\":\"string\",\"description\":\"text 或 markdown\"}},\"required\":[\"content\"]}', "
                            + "1, 0, 'external', 'remote-http', 104, 0)");
        }
        log.info("钉钉通知种子数据已初始化");
    }

    /**
     * v33: 通知渠道多场景配置改造
     * 1. 幂等建表 sys_notification_channel
     * 2. 从 sys_config 迁移旧钉钉配置到新表（仅当新表无数据且旧配置有 webhook 时）
     */
    private void migrateNotificationChannel() {
        try {
            // 1. 幂等建表
            jdbcTemplate.execute(
                    "CREATE TABLE IF NOT EXISTS sys_notification_channel ("
                            + "id BIGINT PRIMARY KEY AUTO_INCREMENT, "
                            + "name VARCHAR(100) NOT NULL COMMENT '渠道名称', "
                            + "channel VARCHAR(20) NOT NULL COMMENT '平台类型', "
                            + "webhook_url VARCHAR(500) NOT NULL COMMENT 'Webhook 地址', "
                            + "secret VARCHAR(200) DEFAULT '' COMMENT '加签密钥', "
                            + "at_mobiles VARCHAR(500) DEFAULT '' COMMENT '默认@手机号', "
                            + "enabled TINYINT DEFAULT 1 COMMENT '是否启用', "
                            + "is_default TINYINT DEFAULT 1 COMMENT '是否默认渠道', "
                            + "scenarios VARCHAR(500) DEFAULT '' COMMENT '绑定场景', "
                            + "remark VARCHAR(500) DEFAULT '' COMMENT '备注', "
                            + "created_by VARCHAR(50) DEFAULT '', "
                            + "updated_by VARCHAR(50) DEFAULT '', "
                            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                            + "deleted TINYINT DEFAULT 0, "
                            + "INDEX idx_channel (channel, deleted), "
                            + "INDEX idx_scenario (scenarios(100), deleted)"
                            + ") COMMENT='通知渠道配置表（支持多场景）'"
            );

            // 2. 迁移旧数据
            Integer existingCount = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM sys_notification_channel WHERE deleted = 0", Integer.class);
            if (existingCount != null && existingCount > 0) {
                log.info("sys_notification_channel 表已有数据（{}条），跳过迁移", existingCount);
                return;
            }

            String webhook = jdbcTemplate.queryForObject(
                    "SELECT config_value FROM sys_config WHERE config_key = 'dingtalk_webhook_url'", String.class);
            if (webhook == null || webhook.isBlank()) {
                log.info("旧钉钉 Webhook 未配置，跳过迁移");
                return;
            }

            String secret = jdbcTemplate.queryForObject(
                    "SELECT config_value FROM sys_config WHERE config_key = 'dingtalk_secret'", String.class);
            String atMobiles = jdbcTemplate.queryForObject(
                    "SELECT config_value FROM sys_config WHERE config_key = 'dingtalk_at_mobiles'", String.class);
            String enabled = jdbcTemplate.queryForObject(
                    "SELECT config_value FROM sys_config WHERE config_key = 'dingtalk_enabled'", String.class);

            jdbcTemplate.update(
                    "INSERT INTO sys_notification_channel (name, channel, webhook_url, secret, at_mobiles, enabled, is_default, scenarios, created_by, updated_by) "
                            + "VALUES (?, 'dingtalk', ?, ?, ?, ?, 1, '', 'system', 'system')",
                    "默認釘釘群",
                    webhook,
                    secret != null ? secret : "",
                    atMobiles != null ? atMobiles : "",
                    "true".equalsIgnoreCase(enabled) ? 1 : 0
            );
            log.info("已从 sys_config 迁移钉钉配置到 sys_notification_channel 表");
        } catch (Exception e) {
            log.warn("通知渠道迁移失败: {}", e.getMessage());
        }
    }

    /** 删除 ai_access_request 表（AI 申请已统一写入 biz_oa_request） */
    private void dropAiAccessRequestTable() {
        try {
            // 检查表是否存在
            Integer tableCount = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'ai_access_request'",
                    Integer.class);
            if (tableCount == null || tableCount == 0) {
                log.info("ai_access_request 表不存在，跳過刪除");
                return;
            }
            jdbcTemplate.update("DROP TABLE ai_access_request");
            log.info("已刪除 ai_access_request 表（AI 申請已統一寫入 biz_oa_request）");
        } catch (Exception e) {
            log.warn("刪除 ai_access_request 表失敗（可忽略）: {}", e.getMessage());
        }
    }

    /**
     * 153 脚本等效：旧资产编号迁移至新格式
     * 旧格式: FA20260916xxx 等 → 新格式: {品牌編碼}-{倉庫編碼}-{分類碼}-{4位序號}
     * 仅处理不符合新格式正则的资产，幂等安全
     */
    private void migrateOldAssetNo() {
        // 新格式正则：两段字母/数字-多段字母/数字-多段字母/数字-4位数字
        String newFormatRegex = "^[A-Z]{2}-[A-Z0-9]+-[A-Z0-9]+-[0-9]{4}$";

        // 0. 补填 company_brand 为 NULL 的资产（按 id 升序，前半 TB，后半 MF）
        try {
            List<Map<String, Object>> nullBrandAssets = jdbcTemplate.queryForList(
                    "SELECT id FROM biz_eam_asset WHERE deleted = 0 AND company_brand IS NULL ORDER BY id");
            if (!nullBrandAssets.isEmpty()) {
                int half = (nullBrandAssets.size() + 1) / 2;
                for (int i = 0; i < nullBrandAssets.size(); i++) {
                    Long assetId = ((Number) nullBrandAssets.get(i).get("id")).longValue();
                    int brand = (i < half) ? 1 : 2; // 前半 TB(1), 后半 MF(2)
                    jdbcTemplate.update("UPDATE biz_eam_asset SET company_brand = ? WHERE id = ?", brand, assetId);
                    log.info("补填 company_brand: id={} → {} ({})", assetId, brand, brand == 1 ? "TB" : "MF");
                }
            }
        } catch (Exception e) {
            log.warn("补填 company_brand 失败: {}", e.getMessage());
        }

        // 0.5 重置错误迁移的 XX- 前缀编号（v1 迁移时 company_brand 为 NULL 导致生成了 XX- 前缀）
        try {
            int resetRows = jdbcTemplate.update(
                    "UPDATE biz_eam_asset SET asset_no = CONCAT('OLD-', id) "
                            + "WHERE deleted = 0 AND asset_no LIKE 'XX-%'");
            if (resetRows > 0) {
                log.info("重置 {} 条 XX- 前缀资产编号", resetRows);
            }
        } catch (Exception e) {
            log.warn("重置 XX- 前缀编号失败: {}", e.getMessage());
        }

        // 1. 查询所有需要迁移的资产（按 id 升序保证序号稳定）
        List<Map<String, Object>> oldAssets;
        try {
            oldAssets = jdbcTemplate.queryForList(
                    "SELECT a.id, a.company_brand, a.location_id, a.category_code, a.asset_no "
                            + "FROM biz_eam_asset a "
                            + "WHERE a.deleted = 0 AND a.asset_no NOT REGEXP ? "
                            + "ORDER BY a.id",
                    newFormatRegex);
        } catch (Exception e) {
            log.warn("查询旧资产编号失败（可忽略）: {}", e.getMessage());
            return;
        }
        if (oldAssets.isEmpty()) {
            log.info("无旧格式资产编号需要迁移");
            return;
        }
        log.info("发现 {} 条旧格式资产编号待迁移", oldAssets.size());

        // 2. 构建 company_brand_id → brand_code 映射
        Map<Long, String> brandCodeMap = new HashMap<>();
        try {
            List<Map<String, Object>> brands = jdbcTemplate.queryForList(
                    "SELECT id, code FROM sys_company_brand WHERE deleted = 0 AND status = 1");
            for (Map<String, Object> b : brands) {
                Long id = ((Number) b.get("id")).longValue();
                brandCodeMap.put(id, (String) b.get("code"));
            }
        } catch (Exception e) {
            log.warn("查询公司品牌失败: {}", e.getMessage());
        }

        // 3. 构建 location_id → 顶级仓库 code 映射
        //    先查所有顶级仓库（parent_id=0），再为每个 location 向上遍历找到其根
        Map<Long, String> locationWarehouseMap = new HashMap<>();
        try {
            // 查所有 location 的 id + parent_id + code
            List<Map<String, Object>> allLocs = jdbcTemplate.queryForList(
                    "SELECT id, parent_id, code FROM biz_eam_location WHERE deleted = 0");
            Map<Long, Long> locParentMap = new HashMap<>();
            Map<Long, String> locCodeMap = new HashMap<>();
            for (Map<String, Object> loc : allLocs) {
                Long id = ((Number) loc.get("id")).longValue();
                Long pid = loc.get("parent_id") != null ? ((Number) loc.get("parent_id")).longValue() : 0L;
                locParentMap.put(id, pid);
                locCodeMap.put(id, (String) loc.get("code"));
            }
            // 为每个 location 向上遍历找顶级仓库
            for (Long locId : locParentMap.keySet()) {
                Long cur = locId;
                int depth = 0;
                while (cur != null && locParentMap.containsKey(cur) && locParentMap.get(cur) != 0L && depth < 20) {
                    cur = locParentMap.get(cur);
                    depth++;
                }
                if (cur != null && locCodeMap.containsKey(cur)) {
                    locationWarehouseMap.put(locId, locCodeMap.get(cur));
                }
            }
        } catch (Exception e) {
            log.warn("构建位置仓库映射失败: {}", e.getMessage());
        }

        // 4. 计算新编号：按 (brandCode, warehouseCode, categoryCode) 分组分配序号
        //    使用 LinkedHashMap 保持插入顺序（已按 id 排序）
        Map<String, List<Long>> groupMap = new LinkedHashMap<>();
        Map<Long, String> assetNewNoMap = new HashMap<>();

        for (Map<String, Object> asset : oldAssets) {
            Long id = ((Number) asset.get("id")).longValue();
            Integer companyBrand = asset.get("company_brand") != null
                    ? ((Number) asset.get("company_brand")).intValue() : null;
            Long locationId = asset.get("location_id") != null
                    ? ((Number) asset.get("location_id")).longValue() : null;
            String categoryCode = asset.get("category_code") != null
                    ? (String) asset.get("category_code") : "";

            // 品牌编码
            String brandCode = "XX";
            if (companyBrand != null) {
                brandCode = brandCodeMap.getOrDefault(companyBrand.longValue(), "XX");
                if ("XX".equals(brandCode)) {
                    brandCode = BizSeqService.companyBrandCode(companyBrand);
                }
            }
            // 仓库编码
            String warehouseCode = "00";
            if (locationId != null) {
                warehouseCode = locationWarehouseMap.getOrDefault(locationId, "00");
            }
            // 分类编码
            String catCode = (categoryCode != null && !categoryCode.isBlank()) ? categoryCode : "00";

            String groupKey = brandCode + "|" + warehouseCode + "|" + catCode;
            groupMap.computeIfAbsent(groupKey, k -> new ArrayList<>()).add(id);
        }

        // 5. 为每组内资产分配序号
        for (Map.Entry<String, List<Long>> entry : groupMap.entrySet()) {
            String[] parts = entry.getKey().split("\\|");
            String prefix = parts[0] + "-" + parts[1] + "-" + parts[2] + "-";
            int seq = 1;
            for (Long assetId : entry.getValue()) {
                assetNewNoMap.put(assetId, prefix + String.format("%04d", seq++));
            }
        }

        // 6. 批量更新（逐条 UPDATE，避免唯一键冲突时全批失败）
        int updated = 0;
        for (Map.Entry<Long, String> entry : assetNewNoMap.entrySet()) {
            try {
                int rows = jdbcTemplate.update(
                        "UPDATE biz_eam_asset SET asset_no = ? WHERE id = ? AND asset_no != ?",
                        entry.getValue(), entry.getKey(), entry.getValue());
                if (rows > 0) {
                    updated++;
                    log.debug("资产编号迁移: id={} → {}", entry.getKey(), entry.getValue());
                }
            } catch (Exception e) {
                log.warn("资产编号迁移失败 id={}: {}", entry.getKey(), e.getMessage());
            }
        }
        log.info("旧资产编号迁移完成: 共更新 {} 条", updated);
    }

    /* ──────────────────────────────────────────────────────────
     *  机翻引擎配置表 (sys_mt_engine) — 幂等建表 + 种子数据
     * ────────────────────────────────────────────────────────── */
    private void migrateMtEngineTable() {
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS sys_mt_engine ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "engine_key VARCHAR(32) NOT NULL UNIQUE COMMENT '引擎标识: mymemory/deepl/openai', "
                        + "engine_name VARCHAR(64) NOT NULL COMMENT '引擎显示名称', "
                        + "api_url VARCHAR(256) COMMENT 'API 地址', "
                        + "api_key VARCHAR(512) COMMENT 'API Key（加密存储）', "
                        + "daily_limit INT DEFAULT 50000 COMMENT '每日字符额度', "
                        + "timeout_ms INT DEFAULT 10000 COMMENT '请求超时（毫秒）', "
                        + "status TINYINT DEFAULT 1 COMMENT '状态: 1=启用 0=停用', "
                        + "config_json TEXT COMMENT '引擎特有配置（JSON）', "
                        + "sort_order INT DEFAULT 0 COMMENT '排序号', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='机翻引擎配置表'");

        // 种子数据: MyMemory（默认启用）
        Long myMemoryCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_mt_engine WHERE engine_key = 'mymemory'", Long.class);
        if (myMemoryCount != null && myMemoryCount == 0) {
            jdbcTemplate.update(
                    "INSERT INTO sys_mt_engine (engine_key, engine_name, api_url, daily_limit, timeout_ms, status, config_json, sort_order) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    "mymemory", "MyMemory 免費翻譯",
                    "https://api.mymemory.translated.net/get",
                    50000, 10000, 1, "{}", 1);
            log.info("已種子化 MyMemory 引擎配置");
        }

        // 种子数据: DeepL（默认停用）
        Long deeplCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_mt_engine WHERE engine_key = 'deepl'", Long.class);
        if (deeplCount != null && deeplCount == 0) {
            jdbcTemplate.update(
                    "INSERT INTO sys_mt_engine (engine_key, engine_name, api_url, daily_limit, timeout_ms, status, config_json, sort_order) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    "deepl", "DeepL API",
                    "https://api-free.deepl.com/v2/translate",
                    500000, 10000, 0, "{}", 2);
            log.info("已種子化 DeepL 引擎配置");
        }

        // 种子数据: OpenAI（默认停用）
        Long openaiCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_mt_engine WHERE engine_key = 'openai'", Long.class);
        if (openaiCount != null && openaiCount == 0) {
            jdbcTemplate.update(
                    "INSERT INTO sys_mt_engine (engine_key, engine_name, api_url, daily_limit, timeout_ms, status, config_json, sort_order) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    "openai", "OpenAI GPT",
                    "https://api.openai.com/v1/chat/completions",
                    1000000, 30000, 0, "{\"model\":\"gpt-4o-mini\"}", 3);
            log.info("已種子化 OpenAI 引擎配置");
        }
    }

}
