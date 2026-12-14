package com.mftb.admin.aspect;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.PermissionDeniedException;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.MerchantPermissionService;
import com.mftb.admin.service.PermissionService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.annotation.Around;
import org.aspectj.lang.annotation.Aspect;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

/**
 * 权限校验切面: 拦截 @RequirePermission 标注的接口方法
 * <p>
 * 当前登录员工由 JwtAuthenticationFilter 写入 Authentication.details
 * <p>
 * 统一门户 Round 3：先做「菜单动作」校验，再做「系统准入」校验。
 * 系统准入默认仅记录 warn（observe 模式），配置项 {@code system-portal.strict-mode=true} 后
 * 会真正拒绝跨系统调用；未归属菜单（{@code system_code=NULL}）与 portal 哨兵均跳过。
 */
@Slf4j
@Aspect
@Component
@RequiredArgsConstructor
public class PermissionAspect {

    /** 个人工作台/公共入口哨兵，与非业务系统一并对准入判定跳过 */
    private static final String PORTAL_SENTINEL = "portal";

    private final PermissionService permissionService;

    /**
     * 商家判定服务用可选字段注入：安全切片测试会显式导入本切面，但不会提供这个 Bean；
     * 缺它时商家分支一律拒绝（保守方向），平台分支不受影响。
     */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private MerchantPermissionService merchantPermissionService;

    /** 菜单反推系统总开关：false 时 Aspect 完全跳过系统准入判定（包括日志），
     *  作为统一门户 Round 6 引入的"一键回退"开关；默认 true，行为与 Round 5 一致。 */
    @Value("${system-portal.enabled:true}")
    private boolean systemPortalEnabled;

    /** 严格模式：true 时无系统准入 → 403；false（默认）时仅日志观察，避免误伤未迁移完的旧入口。 */
    @Value("${system-portal.strict-mode:false}")
    private boolean strictMode;

    @Around("@annotation(permission)")
    public Object check(ProceedingJoinPoint joinPoint, RequirePermission permission) throws Throwable {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        Object details = authentication == null ? null : authentication.getDetails();
        // 商家员工走独立判定：账号表、令牌域、权限口径都与平台不同，不能混进平台分支
        if (details instanceof MerchantPrincipal merchant) {
            return checkMerchant(joinPoint, permission, merchant);
        }
        if (!(details instanceof SysUser user)) {
            log.warn("权限拦截: 未获取到登录员工信息, menu={}, action={}", permission.menu(), permission.action());
            throw new PermissionDeniedException(permission.menu(), permission.action());
        }
        // 1) 菜单动作校验：主菜单不通过时，先回退到 anyOf 备选菜单（同动作换菜单），
        //    再回退到 anyPermissions（菜单+动作成对换），三层都是 OR 且仍默认拒绝。
        String action = permission.action();
        String grantedMenu = null;
        if (permissionService.hasPermission(user, permission.menu(), action)) {
            grantedMenu = permission.menu();
        } else {
            for (String alt : permission.anyOf()) {
                if (permissionService.hasPermission(user, alt, action)) {
                    grantedMenu = alt;
                    break;
                }
            }
            if (grantedMenu == null) {
                grantedMenu = matchAnyPermission(user, permission);
            }
        }
        if (grantedMenu == null) {
            log.warn("权限拦截: 员工 [{}] 无权访问 menu={}, anyOf={}, anyPermissions={}, action={}",
                    user.getUsername(), permission.menu(), java.util.Arrays.toString(permission.anyOf()),
                    java.util.Arrays.toString(permission.anyPermissions()), action);
            throw new PermissionDeniedException(permission.menu(), action);
        }
        // 2) 系统准入校验（Round 3；默认观察模式）——按实际授权的菜单反查归属系统
        checkSystemAccess(user, grantedMenu);
        return joinPoint.proceed();
    }

    /**
     * 商家员工的权限判定（批次6 第二步 S3b）。
     * <p>三层回退与平台一致（menu → anyOf → anyPermissions，全部 OR 且默认拒绝）；
     * 系统准入不单独判——{@code MerchantPermissionService.hasPermission} 内部已强制要求
     * 角色持有该菜单所属系统的准入，商家侧不存在平台那种「观察模式」。
     */
    private Object checkMerchant(ProceedingJoinPoint joinPoint, RequirePermission permission, MerchantPrincipal merchant)
            throws Throwable {
        if (merchantPermissionService == null) {
            log.warn("权限拦截: 商家判定服务不可用，按拒绝处理, menu={}", permission.menu());
            throw new PermissionDeniedException(permission.menu(), permission.action());
        }
        String action = permission.action();
        boolean granted = merchantPermissionService.hasPermission(merchant, permission.menu(), action);
        if (!granted) {
            for (String alt : permission.anyOf()) {
                if (merchantPermissionService.hasPermission(merchant, alt, action)) {
                    granted = true;
                    break;
                }
            }
        }
        if (!granted) {
            for (String entry : permission.anyPermissions()) {
                if (entry == null) {
                    continue;
                }
                int split = entry.indexOf(':');
                String menuKey = split > 0 ? entry.substring(0, split).trim() : "";
                String altAction = split > 0 ? entry.substring(split + 1).trim() : "";
                if (menuKey.isEmpty() || altAction.isEmpty()) {
                    log.error("anyPermissions 条目格式非法（应为 menuKey:action），本次按不命中拒绝: {}", entry);
                    continue;
                }
                if (merchantPermissionService.hasPermission(merchant, menuKey, altAction)) {
                    granted = true;
                    break;
                }
            }
        }
        if (!granted) {
            log.warn("权限拦截: 商家员工 [{}] 无权访问 menu={}, anyOf={}, action={}",
                    merchant.loginAccount(), permission.menu(), java.util.Arrays.toString(permission.anyOf()), action);
            throw new PermissionDeniedException(permission.menu(), action);
        }
        return joinPoint.proceed();
    }

    /**
     * 命中 {@code anyPermissions} 里的某一项时返回该项菜单（用于后续系统准入按实际授权菜单反查），
     * 否则返回 null。
     * <p>格式非法的条目当不命中处理并记 error：写错注解应该是“拒得下来 + 日志能看到”，
     * 不能像拿默认值那样把未校验的跨菜单能力放出去。
     */
    private String matchAnyPermission(SysUser user, RequirePermission permission) {
        for (String entry : permission.anyPermissions()) {
            if (entry == null) {
                continue;
            }
            int split = entry.indexOf(':');
            String menuKey = split > 0 ? entry.substring(0, split).trim() : "";
            String altAction = split > 0 ? entry.substring(split + 1).trim() : "";
            if (menuKey.isEmpty() || altAction.isEmpty()) {
                log.error("anyPermissions 条目格式非法（应为 menuKey:action），本次按不命中拒绝: {}", entry);
                continue;
            }
            if (permissionService.hasPermission(user, menuKey, altAction)) {
                return menuKey;
            }
        }
        return null;
    }

    /**
     * 通过 menuKey 反查归属系统，再判定当前员工是否具有该系统准入。
     * 未登记 / portal 哨兵 / 无 system_code 的菜单 → 跳过；
     * 严格模式关闭时只 warn，不改变响应。
     */
    private void checkSystemAccess(SysUser user, String menuKey) {
        if (!systemPortalEnabled) {
            // 一键回退：开关关闭时既不拒绝也不写日志，行为与旧版本完全一致
            return;
        }
        String systemCode = permissionService.resolveSystemCodeOfMenu(menuKey);
        if (!StringUtils.hasText(systemCode) || PORTAL_SENTINEL.equalsIgnoreCase(systemCode)) {
            return;
        }
        if (permissionService.hasSystemAccess(user, systemCode)) {
            return;
        }
        if (strictMode) {
            log.warn("系统准入拒绝: 员工 [{}] 无权访问 system={}, menu={}（strict-mode=true）",
                    user.getUsername(), systemCode, menuKey);
            // 复用 PermissionDeniedException 保持错误契约（HTTP 200 + code=403）
            throw new PermissionDeniedException(menuKey, "system:" + systemCode);
        }
        log.warn("系统准入观察: 员工 [{}] 缺少 system={} 准入但已放行（strict-mode=false）",
                user.getUsername(), systemCode);
    }
}
