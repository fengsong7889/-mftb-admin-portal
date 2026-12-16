# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- ============================================================
-- 397: 商家员工账号令牌版本列 biz_merchant_account.token_version
--
-- 背景：商家自助改密（POST /api/merchant-auth/change-password）落地。
--       商家令牌是无状态 JWT（jwt.expiration = 24h），库里没有任何会话登记位，
--       改密后改密前签发的令牌仍然有效到自然过期——被盗令牌的主人改了密码，
--       攻击者却还坐在里面，改密这件事对已被窃取的会话毫无作用。
--
-- 口径：签发商家令牌时把当前 token_version 写进 tv 声明；每改一次密码 +1。
--       MerchantAuthenticationFilter 每请求复核时版本不匹配即按 401 处理，
--       旧令牌立刻失效，强制用新口令重新登录。
--
-- 兼容：DEFAULT 0 —— 存量账号与改列之前签发的令牌（无 tv 声明）都按 0 比对，
--       因此加列不会把在线商家踢下线，也不会让老令牌突然可用。
--
-- 实际幂等保证由 Java 迁移负责：
--       BizDataInitializer 的 biz:merchant-account-token-version-v1
--       （applyOnce + 后置校验），并已登记进 db/migrations/catalog.json；
--       同时该列进了结构契约层，每次启动自愈，不受 applyOnce 记账影响。
-- 回滚：只增列不改语义，旧代码不引用该列，保留列即为回滚，禁止 DROP COLUMN。
-- ============================================================
ALTER TABLE biz_merchant_account
    ADD COLUMN token_version INT NOT NULL DEFAULT 0
        COMMENT '令牌版本号：改密即 +1，签发时写入 tv 声明，不匹配立刻失效' AFTER status;
