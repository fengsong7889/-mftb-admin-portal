/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.SchemaPhase;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 员工登录日志按登录通道分列：{@code sys_login_log.login_channel}（web=后台网页 / app=商家端 APP）。
 *
 * <p>后台与商家端 APP 可同时在线（2026-12-15 用户定版）后，登录日志仍按「用户」一刀切：
 * 任一端登录都会把该用户其他在线记录标成「离线-超时退出」——在 APP 登录一次，后台那条正在用的会话就显示超时下线。
 * 分列后新登录只关闭同通道的旧记录。
 *
 * <p>存量记录一律回填 web：加列前的记录无法事后区分通道，按默认归入后台；值域由检查约束兜底。
 * 表本身在全新环境可能不存在（历史上只由 sql/10_login_log.sql 建），这里一并幂等建表，
 * 避免版本校验在空库上失败而阻断启动。
 */
@Slf4j
@Component
@RequiredArgsConstructor
@Order(1)
public class LoginLogSchemaInitializer implements CommandLineRunner {

    public static final String VERSION_KEY = "core:login-log-channel-v1.0";

    public static final String TABLE = "sys_login_log";

    public static final String CHANNEL_CHECK = "chk_sys_login_log_channel";

    /** 全新环境建表：与 sql/10_login_log.sql 同列，并带上本次新增的通道列与检查约束 */
    public static final String CREATE_TABLE_DDL = "CREATE TABLE IF NOT EXISTS sys_login_log ("
            + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
            + "user_id BIGINT NOT NULL COMMENT '用户ID (关联 sys_user.id)', "
            + "username VARCHAR(64) NOT NULL COMMENT '登录账号', "
            + "emp_id VARCHAR(32) NULL COMMENT '员工工号', "
            + "employee_name VARCHAR(64) NULL COMMENT '员工姓名', "
            + "department_id BIGINT NULL COMMENT '部门ID', "
            + "department_name VARCHAR(256) NULL COMMENT '部门全路径快照', "
            + "login_time DATETIME NOT NULL COMMENT '登录时间', "
            + "logout_time DATETIME NULL COMMENT '退出时间 (NULL=在线中)', "
            + "logout_reason VARCHAR(32) NULL COMMENT '退出原因: manual=主动退出, timeout=系统超时退出, forced=管理员强制下线', "
            + "login_channel VARCHAR(16) NOT NULL DEFAULT 'web' COMMENT '登录通道: web=后台网页, app=商家端APP', "
            + "ip_address VARCHAR(64) NULL COMMENT '登录IP地址', "
            + "user_agent VARCHAR(512) NULL COMMENT '浏览器 User-Agent', "
            + "created_at DATETIME NULL COMMENT '记录创建时间', "
            + "INDEX idx_user_id (user_id), "
            + "INDEX idx_login_time (login_time), "
            + "INDEX idx_logout_time (logout_time), "
            + "INDEX idx_department_id (department_id), "
            + "CONSTRAINT " + CHANNEL_CHECK + " CHECK (login_channel IN ('web', 'app'))"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='员工登录日志表'";

    /** 存量表补列：NOT NULL DEFAULT 让存量行直接落 web，不需要再跑回填 UPDATE */
    public static final String ADD_CHANNEL_COLUMN_DDL = "ALTER TABLE sys_login_log ADD COLUMN login_channel "
            + "VARCHAR(16) NOT NULL DEFAULT 'web' COMMENT '登录通道: web=后台网页, app=商家端APP' AFTER logout_reason";

    /** 与补列分两条执行：补列可走 INSTANT，加检查约束需要校验存量行，合在一条会把补列也拖成整表拷贝 */
    public static final String ADD_CHANNEL_CHECK_DDL = "ALTER TABLE sys_login_log ADD CONSTRAINT "
            + CHANNEL_CHECK + " CHECK (login_channel IN ('web', 'app'))";

    @SuppressWarnings("unused")
    private static final SchemaPhase PHASE = SchemaPhase.BASE_STRUCTURE;

    private final JdbcTemplate jdbcTemplate;
    private final SchemaVersionTracker versionTracker;

    @Override
    public void run(String... args) {
        versionTracker.applyOnce(VERSION_KEY, this::doMigrate, this::verify);
    }

    private void doMigrate() {
        jdbcTemplate.execute(CREATE_TABLE_DDL);
        if (!columnExists()) {
            jdbcTemplate.execute(ADD_CHANNEL_COLUMN_DDL);
        }
        if (!checkExists()) {
            jdbcTemplate.execute(ADD_CHANNEL_CHECK_DDL);
        }
        log.info("sys_login_log.login_channel 及检查约束 {} 已就绪", CHANNEL_CHECK);
    }

    /** 后置校验：列与检查约束都真的落地才记成功版本，缺任一项下次启动重试 */
    private void verify() {
        if (!columnExists()) {
            throw new IllegalStateException("sys_login_log.login_channel 列未就绪");
        }
        if (!checkExists()) {
            throw new IllegalStateException("sys_login_log 检查约束 " + CHANNEL_CHECK + " 未就绪");
        }
    }

    private boolean columnExists() {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'login_channel'",
                Integer.class, TABLE);
        return count != null && count > 0;
    }

    private boolean checkExists() {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ? "
                        + "AND CONSTRAINT_TYPE = 'CHECK' AND ENFORCED = 'YES'",
                Integer.class, TABLE, CHANNEL_CHECK);
        return count != null && count > 0;
    }
}
