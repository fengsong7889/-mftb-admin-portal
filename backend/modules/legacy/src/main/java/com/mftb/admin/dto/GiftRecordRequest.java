package com.mftb.admin.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

/**
 * 赠送申请请求
 */
@Data
public class GiftRecordRequest {

    @NotNull(message = "集團不能為空")
    private Long groupId;

    @NotNull(message = "門店不能為空")
    private Long storeId;

    @NotBlank(message = "品牌不能為空")
    private String brand;

    @NotBlank(message = "廣告類型不能為空")
    private String adType;

    /**
     * 业务分类: 1=外卖到家 2=团购到店（与 GiftBusiness 同取值）。
     * <p>不传按外卖到家回落（存量语义）；非 1/2 的取值由服务层拒绝，不得猜业务入账。
     */
    private Integer businessType;

    @NotNull(message = "贈送天數不能為空")
    @Min(value = 1, message = "贈送數量必須大於 0")
    private Integer giftDays;

    @NotNull(message = "有效期不能為空")
    @Min(value = 1, message = "有效期必須大於 0")
    private Integer validDays;

    @NotBlank(message = "贈送原因不能為空")
    @Size(max = 500, message = "贈送原因最長 500 字")
    private String reason;

    /** 凭证URL列表 */
    private List<String> credentials;

    /** 审批流程编号（赠送审批通过后写入，可选） */
    private String approvalNo;
}
