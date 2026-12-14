package com.mftb.admin.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.math.BigDecimal;
import java.util.List;

/**
 * 门店新增/编辑请求
 * <p>
 * 门店ID（store_code）由系统按 MD+6位序号自增生成，不接受前端传入
 */
@Data
public class StoreRequest {

    @NotNull(message = "所屬集團不能為空")
    private Long groupId;

    @NotBlank(message = "門店名稱不能為空")
    private String storeName;

    /** 所属品牌 */
    private String brand;

    /** 业务频道 */
    private String bizChannel;

    /** 登录主账号 */
    private String loginAccount;

    /** 所在区域/商圈: 1=黑沙环区 … 11=黑沙滩区（盘活复苏按商圈售卖时跟随门店） */
    private Integer region;

    /** 门店品类编码（字典见 StoreCategory，如 hotpot=火鍋；可空，空则标签文案不带品类） */
    private String category;

    /** 门店地址 */
    private String address;

    /** 主营时段码值：1=早餐 2=午餐 3=下午茶 4=晚餐 5=宵夜；仅美食外卖门店可填 */
    private Integer mainPeriod;

    /** 辅营时段码值（1~2 个，不可与主营重复）；仅美食外卖门店可填 */
    private List<Integer> secondaryPeriods;

    /** 门店分组（平台运营分组 A~F；可空） */
    @Size(max = 8, message = "門店分組最多 8 個字符")
    private String storeGroup;

    /** 门店币种：MOP=澳門幣 / HKD=港幣 / CNY=人民幣；可空 */
    @Size(max = 8, message = "門店貨幣最多 8 個字符")
    private String currency;

    /** 老闆聯繫電話 */
    @Size(max = 32, message = "老闆聯繫電話最多 32 個字符")
    private String bossPhone;

    /** 經度（-180 ~ 180；可空） */
    private BigDecimal longitude;

    /** 緯度（-90 ~ 90；可空） */
    private BigDecimal latitude;

    /** 衞生署編號 */
    @Size(max = 64, message = "衞生署編號最多 64 個字符")
    private String hygieneNo;

    /** 登記證編號 */
    @Size(max = 64, message = "登記證編號最多 64 個字符")
    private String regCertNo;

    /** 納税人編號 */
    @Size(max = 64, message = "納税人編號最多 64 個字符")
    private String taxpayerNo;

    /** 入驻状态：1=已入驻 2=未入驻；不传则不改状态也不写操作人/时间 */
    private Integer settleStatus;

    /** 入驻联系人 */
    @Size(max = 64, message = "聯繫人最多 64 個字符")
    private String settleContact;

    /** 入驻备注 / 跟进记录 */
    @Size(max = 255, message = "備註最多 255 個字符")
    private String settleRemark;

    /** 门店状态：1=正常 2=已关闭 */
    private Integer storeStatus;

    /** 营业状态：1=营业中 2=休息中 */
    private Integer businessStatus;

    /** 自定義商圈（必须存在于 biz_groupbuy_district） */
    private Long customDistrictId;

    /** 團購門店分類（必须为 biz_groupbuy_store_category 的叶子级） */
    private Long groupbuyCategoryId;

    /** 門店等級：1=大KA 2=充值大戶 3=A級 4=B級 5=C級 6=D級 7=E級 */
    @Min(value = 1, message = "門店等級最小為 1")
    @Max(value = 7, message = "門店等級最大為 7")
    private Integer storeLevel;

    /** 服務設施ID（均必须存在于 biz_groupbuy_facility） */
    private List<Long> facilityIds;

    /** 套餐默認有效期（天） */
    @Min(value = 1, message = "套餐有效期至少 1 天")
    @Max(value = 3650, message = "套餐有效期最多 3650 天")
    private Integer packageExpireDays;
}
