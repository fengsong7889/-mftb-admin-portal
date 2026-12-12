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
        vo.setUpdatedBy(store.getUpdatedBy());
        vo.setCreatedAt(store.getCreatedAt());
        vo.setUpdatedAt(store.getUpdatedAt());
        return vo;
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
