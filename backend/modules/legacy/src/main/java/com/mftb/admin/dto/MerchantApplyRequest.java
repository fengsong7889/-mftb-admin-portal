/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 商家端 APP 免登入驻申请请求。
 * <p>这是**没有登录态**的入口，字段一律只当"申请人填的原始文本"处理：
 * 集团、门店编码、入驻状态、品牌一律由服务端固定，前端传什么都不采信。
 * <p>电话只收号码本体，{@code +853} 前缀由服务端拼接后落 biz_store.boss_phone，
 * 避免同一家店因为前端拼法不同落成两条记录。
 */
@Data
public class MerchantApplyRequest {

    /** 聯繫人姓名 */
    @NotBlank(message = "請輸入聯繫人")
    @Size(max = 64, message = "聯繫人最多 64 個字符")
    private String contact;

    /** 聯繫電話（不含国家码，6~12 位数字） */
    @NotBlank(message = "請輸入聯繫電話")
    @Pattern(regexp = "\\d{6,12}", message = "請輸入正確的聯繫電話")
    private String phone;

    /** 門店名稱 */
    @NotBlank(message = "請輸入門店名稱")
    @Size(max = 128, message = "門店名稱最多 128 個字符")
    private String storeName;

    /** 門店地址 */
    @NotBlank(message = "請輸入門店地址")
    @Size(max = 256, message = "門店地址最多 256 個字符")
    private String address;

    /** 業務頻道码值：1=美食外賣 2=超市百貨 3=團購到店（服务端再按白名单裁决） */
    @NotBlank(message = "請選擇業務頻道")
    private String bizChannel;

    /** 滑块安全验证签发的一次性 Token（5 分钟有效，提交即消费） */
    @NotBlank(message = "請先完成安全驗證")
    private String captchaToken;
}
