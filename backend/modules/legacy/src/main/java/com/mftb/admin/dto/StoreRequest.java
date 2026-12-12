package com.mftb.admin.dto;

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
}
