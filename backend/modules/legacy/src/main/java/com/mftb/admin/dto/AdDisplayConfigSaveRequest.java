/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 广告展示配置保存请求
 * <p>
 * 广告类型与频道由路径参数承载，这里只放可编辑内容。
 * 图片只接受本服务上传接口产出的 object_key（服务端再校验一次格式），
 * 不接受任意外链，避免把业务数据变成外链跳板。
 */
@Data
public class AdDisplayConfigSaveRequest {

    /** 销售总开关；null 视为开启 */
    private Boolean salesEnabled;

    /** 广告封面图 object_key；空串表示清空 */
    @Size(max = 128)
    private String coverImg;

    /** 广告介绍图 object_key；空串表示清空 */
    @Size(max = 128)
    private String introImg;

    /** 广告示例图 object_key；空串表示清空 */
    @Size(max = 128)
    private String exampleImg;

    /** 广告宣传语，最多 20 字；空串表示清空 */
    @Size(max = 20, message = "廣告宣傳語最多 20 字")
    private String slogan;
}
