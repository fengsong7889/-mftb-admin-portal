/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.constant;

import java.util.Set;

/**
 * 门店入駐状态常量。
 * <p>
 * biz_store.settle_status 的唯一真值来源，落库为 TINYINT，严禁在业务代码里散落魔法数字。
 * 参考 SQL: backend/sql/376_merchant_settle_fields.sql。
 * <p>
 * 「入駐由门店派生」：不建独立申请表，同一门店按本列分流到后台两个菜单视图——
 * 「商家入駐」收 {@link #SETTLED} 与 {@link #APPLYING}，「未入駐商家」只收 {@link #UNSETTLED}。
 */
public final class SettleStatus {

    private SettleStatus() {
    }

    /** 已入駐：运营中的门店（存量门店一律按此处理） */
    public static final int SETTLED = 1;

    /** 未入駐：源系统「未入駐商家」，尚无业务归属 */
    public static final int UNSETTLED = 2;

    /**
     * 申請中：商家端 APP 免登提交的入駐申请，待运营在「商家入駐」跟进。
     * <p>2026-12-16 用户定版：申请记录必须出现在「商家入駐」菜单，而该菜单只查
     * 「已入駐」，因此新增本档而不是把申请直接写成已入駐——否则运营无法从状态上
     * 区分「刚提交待跟进」与「已入駐」，只能靠备注猜。
     */
    public static final int APPLYING = 3;

    /** 全部合法取值（门店新增/编辑表单的入参校验用） */
    public static final Set<Integer> ALL = Set.of(SETTLED, UNSETTLED, APPLYING);
}
