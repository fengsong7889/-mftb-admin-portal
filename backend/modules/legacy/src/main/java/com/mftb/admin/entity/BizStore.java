package com.mftb.admin.entity;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 门店实体
 */
@Data
@TableName("biz_store")
public class BizStore {

    @TableId
    private Long id;

    /** 所属集团ID */
    private Long groupId;

    /** 门店ID（如 S1001） */
    private String storeCode;

    /** 门店名称 */
    private String storeName;

    /** 所属品牌: flashBee / mFood / flashBee,mFood */
    private String brand;

    /** 业务频道 */
    private String bizChannel;

    /** 登录主账号 */
    private String loginAccount;

    /** 所在区域/商圈: 1=黑沙环区 … 11=黑沙滩区（与广告定价商圈枚举一致） */
    private Integer region;

    /** 门店品类编码（字典见 StoreCategory，如 hotpot=火鍋；金字招牌「{品類}」文案取此值） */
    private String category;

    /** 门店地址（用户手动输入） */
    private String address;

    /** 主营时段码值：1=早餐 2=午餐 3=下午茶 4=晚餐 5=宵夜（仅美食外卖门店有值） */
    private Integer mainPeriod;

    /** 辅营时段码值，逗号分隔（1~2 个，不可与主营重复；仅美食外卖门店有值） */
    private String secondaryPeriods;

    /** 最后更新人 */
    private String updatedBy;

    /** 逻辑删除 */
    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
