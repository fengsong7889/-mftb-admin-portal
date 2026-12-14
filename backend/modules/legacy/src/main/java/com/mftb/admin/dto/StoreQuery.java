package com.mftb.admin.dto;

import lombok.Getter;
import lombok.Setter;

/**
 * 门店列表查询条件
 */
@Getter
@Setter
public class StoreQuery extends AuditPageQuery {

    /** 所属集团ID（精确匹配，供指定集团查询使用） */
    private Long groupId;

    /** 所属集团ID/名称（模糊匹配） */
    private String groupKeyword;

    /** 门店ID/名称（模糊匹配） */
    private String keyword;

    /** 所属品牌 */
    private String brand;

    /** 入驻状态：1=已入驻 2=未入驻；商家入駐 / 未入駐商家 视图用 */
    private Integer settleStatus;

    /** 业务频道（历史模糊匹配参数，保留以兼容广告销售等既有调用方） */
    private String bizChannel;

    /** 主营业务类型（精确）：delivery＝含到家业务（1 或 2）；groupBuy＝含到店业务（3） */
    private String bizType;

    /** 商家数据范围（S4）：限定门店 id 集合；null=不限制（平台会话），空集合=无任何门店 */
    private java.util.List<Long> storeIds;
}
