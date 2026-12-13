package com.mftb.admin.dto;

import com.mftb.admin.constant.StoreCategory;
import com.mftb.admin.entity.BizStore;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;

/**
 * 门店视图对象
 */
@Data
public class StoreVO {

    private Long id;
    private Long groupId;
    private String groupCode;
    private String groupName;
    private String storeCode;
    private String storeName;
    private String brand;
    private String bizChannel;
    private String loginAccount;
    /** 所在区域/商圈: 1=黑沙环区 … 11=黑沙滩区 */
    private Integer region;
    /** 门店品类编码（字典见 StoreCategory） */
    private String category;
    /** 门店品类名称（如 火鍋；未配置品类时为 null） */
    private String categoryName;
    /** 门店地址 */
    private String address;
    /** 主营时段码值：1=早餐 2=午餐 3=下午茶 4=晚餐 5=宵夜 */
    private Integer mainPeriod;
    /** 辅营时段码值列表（1~2 个，不可与主营重复） */
    private List<Integer> secondaryPeriods;
    /** 门店分组（A~F） */
    private String storeGroup;
    /** 门店币种：MOP/HKD/CNY */
    private String currency;
    /** 老闆聯繫電話 */
    private String bossPhone;
    /** 經度 */
    private BigDecimal longitude;
    /** 緯度 */
    private BigDecimal latitude;
    /** 衞生署編號 */
    private String hygieneNo;
    /** 登記證編號 */
    private String regCertNo;
    /** 納税人編號 */
    private String taxpayerNo;
    /** 入驻状态：1=已入驻 2=未入驻 */
    private Integer settleStatus;
    /** 入驻联系人 */
    private String settleContact;
    /** 入驻备注 / 跟进记录 */
    private String settleRemark;
    /** 入驻或最近跟进操作人 */
    private String settleOperator;
    /** 入驻或最近跟进时间 */
    private LocalDateTime settleAt;

    /** 门店状态：1=正常 2=已关闭 */
    private Integer storeStatus;

    /** 营业状态：1=营业中 2=休息中 */
    private Integer businessStatus;

    /** 近7天客单价（到家订单金额均值，无单为 null；口径见 StoreServiceImpl#fillBusinessViewFields） */
    private java.math.BigDecimal avgTicket7d;

    /** 最新合同编号（无合同为 null） */
    private String contractNo;

    /** 合同期（yyyy-MM-dd ~ yyyy-MM-dd，无合同为 null） */
    private String contractPeriod;

    /** 签约状态：1=已签约（存在生效中合同） 2=未签约（无合同或已过期/终止）。由合同推导，不另存一份 */
    private Integer signStatus;

    /** 自定義商圈ID（團購到店视图；与 region 表示的行政商圈并存） */
    private Long customDistrictId;

    /** 自定義商圈名称 */
    private String customDistrictName;

    /** 團購門店分類ID */
    private Long groupbuyCategoryId;

    /** 團購門店分類路径（如「美食 / 火鍋 / 廣東打邊爐」） */
    private String groupbuyCategoryName;

    /** 門店等級：1~5 */
    private Integer storeLevel;

    /** 服務設施ID */
    private List<Long> facilityIds;

    /** 服務設施名称 */
    private List<String> facilityNames;

    /** 套餐默認有效期（天） */
    private Integer packageExpireDays;
    /** 已绑定的BD列表（一家门店可绑定多个） */
    private List<StoreBdVO> bdList;
    private String updatedBy;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static StoreVO from(BizStore store, String groupCode, String groupName) {
        StoreVO vo = new StoreVO();
        vo.setId(store.getId());
        vo.setGroupId(store.getGroupId());
        vo.setGroupCode(groupCode);
        vo.setGroupName(groupName);
        vo.setStoreCode(store.getStoreCode());
        vo.setStoreName(store.getStoreName());
        vo.setBrand(store.getBrand());
        vo.setBizChannel(store.getBizChannel());
        vo.setLoginAccount(store.getLoginAccount());
        vo.setRegion(store.getRegion());
        vo.setCategory(store.getCategory());
        vo.setCategoryName(StoreCategory.labelOf(store.getCategory()));
        vo.setAddress(store.getAddress());
        vo.setMainPeriod(store.getMainPeriod());
        vo.setSecondaryPeriods(parsePeriods(store.getSecondaryPeriods()));
        vo.setStoreGroup(store.getStoreGroup());
        vo.setCurrency(store.getCurrency());
        vo.setBossPhone(store.getBossPhone());
        vo.setLongitude(store.getLongitude());
        vo.setLatitude(store.getLatitude());
        vo.setHygieneNo(store.getHygieneNo());
        vo.setRegCertNo(store.getRegCertNo());
        vo.setTaxpayerNo(store.getTaxpayerNo());
        vo.setSettleStatus(store.getSettleStatus());
        vo.setSettleContact(store.getSettleContact());
        vo.setSettleRemark(store.getSettleRemark());
        vo.setSettleOperator(store.getSettleOperator());
        vo.setSettleAt(store.getSettleAt());
        vo.setStoreStatus(store.getStoreStatus());
        vo.setBusinessStatus(store.getBusinessStatus());
        vo.setCustomDistrictId(store.getCustomDistrictId());
        vo.setGroupbuyCategoryId(store.getGroupbuyCategoryId());
        vo.setStoreLevel(store.getStoreLevel());
        vo.setPackageExpireDays(store.getPackageExpireDays());
        vo.setFacilityIds(parseIds(store.getFacilityIds()));
        vo.setUpdatedBy(store.getUpdatedBy());
        vo.setCreatedAt(store.getCreatedAt());
        vo.setUpdatedAt(store.getUpdatedAt());
        return vo;
    }

    /** 逗号分隔的主键 CSV → 列表；脏值跳过，与 parsePeriods 同一口径。 */
    private static List<Long> parseIds(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        List<Long> ids = new java.util.ArrayList<>();
        for (String part : raw.split(",")) {
            String trimmed = part.trim();
            if (trimmed.isEmpty()) {
                continue;
            }
            try {
                ids.add(Long.parseLong(trimmed));
            } catch (NumberFormatException ignored) {
                // 脏值跳过，不让一行坏数据把整个列表打挂
            }
        }
        return ids;
    }

    /** 逗号分隔码值 → 列表；脏值跳过而不是抛错，避免存量脏数据让整个列表 500。 */
    private static List<Integer> parsePeriods(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        return Arrays.stream(raw.split(","))
                .map(String::trim)
                .filter(item -> !item.isEmpty())
                .map(item -> {
                    try {
                        return Integer.valueOf(item);
                    } catch (NumberFormatException ignored) {
                        return null;
                    }
                })
                .filter(java.util.Objects::nonNull)
                .toList();
    }
}
