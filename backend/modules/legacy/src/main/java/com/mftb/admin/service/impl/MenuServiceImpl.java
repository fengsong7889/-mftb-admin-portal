package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.common.PermissionDeniedException;
import com.mftb.admin.dto.MenuRequest;
import com.mftb.admin.dto.MenuVO;
import com.mftb.admin.entity.SysMenu;
import com.mftb.admin.mapper.SysMenuMapper;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.security.MerchantDataScope;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.MenuService;
import com.mftb.admin.service.PermissionService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 系统菜单配置服务实现
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MenuServiceImpl implements MenuService {

    private final SysMenuMapper sysMenuMapper;
    private final OperatorResolver operatorResolver;
    private final PermissionService permissionService;
    private final com.mftb.admin.service.MerchantPermissionService merchantPermissionService;

    @Override
    public List<MenuVO> list() {
        List<SysMenu> menus = sysMenuMapper.selectList(
                new LambdaQueryWrapper<SysMenu>()
                        .orderByAsc(SysMenu::getSort)
                        .orderByAsc(SysMenu::getId));
        Map<Long, String> nameMap = new HashMap<>();
        menus.forEach(m -> nameMap.put(m.getId(), m.getName()));
        return menus.stream()
                .map(m -> MenuVO.from(m, nameMap.get(m.getParentId())))
                .toList();
    }

    @Override
    public List<MenuVO> tree() {
        List<SysMenu> menus = sysMenuMapper.selectList(
                new LambdaQueryWrapper<SysMenu>()
                        .orderByAsc(SysMenu::getSort)
                        .orderByAsc(SysMenu::getId));
        return buildTree(menus);
    }

    @Override
    public List<MenuVO> myTree() {
        SysUser user = operatorResolver.currentUser();
        if (user == null) {
            // 商家会话没有 sys_user：按商家权限判定给导航，否则商家登录后侧栏永远是空的
            MerchantPrincipal merchant = MerchantDataScope.current();
            if (merchant != null) {
                return filterMerchantNavigation(tree(), merchant);
            }
            throw new PermissionDeniedException("menus", "view");
        }
        // 系统权限一次请求内复用，菜单权限仍由现有角色/部门合并引擎裁决。
        return filterNavigation(tree(), null, permissionService.navigationSnapshot(user));
    }

    /**
     * 商家导航（S4）：只保留角色持有 view 的页面菜单；目录本身不判权限，有可见子菜单就保留。
     * <p>白名单、集團側角色、系统准入都由 {@code MerchantPermissionService.hasPermission} 内部强制，
     * 这里不重复判，也不会把平台菜单放进商家导航。
     */
    private List<MenuVO> filterMerchantNavigation(List<MenuVO> nodes, MerchantPrincipal merchant) {
        List<MenuVO> result = new ArrayList<>();
        for (MenuVO node : nodes) {
            if (!Integer.valueOf(1).equals(node.getStatus())) {
                continue;
            }
            List<MenuVO> children = filterMerchantNavigation(
                    node.getChildren() == null ? List.of() : node.getChildren(), merchant);
            boolean permitted = Integer.valueOf(2).equals(node.getType())
                    && merchantPermissionService.hasPermission(merchant, node.getMenuKey(), "view");
            if (!permitted && children.isEmpty()) {
                continue;
            }
            node.setChildren(children);
            node.setUpdatedBy(null);
            node.setCreatedAt(null);
            node.setUpdatedAt(null);
            node.setComponent(null);
            result.add(node);
        }
        return result;
    }

    private List<MenuVO> filterNavigation(List<MenuVO> nodes, String inheritedSystem,
                                         PermissionService.NavigationSnapshot access) {
        List<MenuVO> result = new ArrayList<>();
        for (MenuVO node : nodes) {
            if (!Integer.valueOf(1).equals(node.getStatus())) continue;
            String owner = StringUtils.hasText(node.getSystemCode()) ? node.getSystemCode() : inheritedSystem;
            List<MenuVO> children = filterNavigation(node.getChildren(), owner, access);
            boolean admitted = access.superAdmin() || "portal".equals(owner)
                    || (StringUtils.hasText(owner) && access.systems().contains(owner));
            // 显式归属其它系统的子菜单可以提升；禁止返回无准入的外层目录名称。
            if (!admitted) {
                result.addAll(children);
                continue;
            }
            boolean permitted = Integer.valueOf(2).equals(node.getType())
                    && (access.superAdmin() || access.menus().getOrDefault(node.getMenuKey(), Set.of()).contains("view"));
            if (!permitted && children.isEmpty()) continue;
            node.setChildren(children);
            node.setSystemCode(owner);
            // 用户导航不需要操作人、更新时间和后端组件名。
            node.setUpdatedBy(null);
            node.setCreatedAt(null);
            node.setUpdatedAt(null);
            node.setComponent(null);
            if (permitted) {
                node.setActions(node.getActions().stream()
                        .filter(action -> access.superAdmin()
                                || access.menus().getOrDefault(node.getMenuKey(), Set.of()).contains(action))
                        .toList());
            } else {
                // 仅为已授权子菜单保留的目录，不给目录本身添加可点击路径或动作。
                node.setPath(null);
                node.setActions(List.of());
            }
            result.add(node);
        }
        return result;
    }

    @Override
    public MenuVO detail(Long id) {
        SysMenu menu = requireMenu(id);
        String parentName = null;
        if (menu.getParentId() != null) {
            SysMenu parent = sysMenuMapper.selectById(menu.getParentId());
            parentName = parent == null ? null : parent.getName();
        }
        return MenuVO.from(menu, parentName);
    }

    @Override
    @Transactional
    public MenuVO create(MenuRequest request) {
        requireSuperAdmin("新增菜單");
        validateParent(request.getParentId(), null);
        requireMenuKeyUnique(request.getMenuKey(), null);
        SysMenu menu = new SysMenu();
        menu.setParentId(normalizeParentId(request.getParentId()));
        menu.setMenuKey(request.getMenuKey().trim());
        menu.setName(request.getName().trim());
        menu.setNameEn(StringUtils.hasText(request.getNameEn()) ? request.getNameEn().trim() : null);
        menu.setPath(StringUtils.hasText(request.getPath()) ? request.getPath().trim() : null);
        menu.setComponent(StringUtils.hasText(request.getComponent()) ? request.getComponent().trim() : null);
        menu.setIcon(StringUtils.hasText(request.getIcon()) ? request.getIcon().trim() : null);
        menu.setType(request.getType());
        menu.setSort(request.getSort() == null ? 0 : request.getSort());
        menu.setActions(JsonUtils.toJson(CollectionUtils.isEmpty(request.getActions()) ? List.of() : request.getActions()));
        menu.setStatus(request.getStatus() == null ? 1 : request.getStatus());
        menu.setDeleted(0);
        menu.setUpdatedBy(operatorResolver.currentOperatorName());
        sysMenuMapper.insert(menu);
        // 菜单新增可能引入新的 menuKey，让所有实例的权限快照自动失效
        permissionService.evictAll();
        return MenuVO.from(menu);
    }

    @Override
    @Transactional
    public MenuVO update(Long id, MenuRequest request) {
        SysMenu menu = requireMenu(id);
        // 守卫必须在写之前：非内置超管只允许改菜单名称，结构字段一律拒绝
        requireNameOnlyChange(menu, request);
        validateParent(request.getParentId(), id);
        requireMenuKeyUnique(request.getMenuKey(), id);

        String name = request.getName().trim();
        String menuKey = request.getMenuKey().trim();
        log.info("更新菜单 id={}, menuKey={}, name={}", id, menuKey, name);

        LambdaUpdateWrapper<SysMenu> updateWrapper = new LambdaUpdateWrapper<SysMenu>()
                .eq(SysMenu::getId, id)
                .set(SysMenu::getParentId, normalizeParentId(request.getParentId()))
                .set(SysMenu::getMenuKey, menuKey)
                .set(SysMenu::getName, name)
                .set(SysMenu::getNameEn, StringUtils.hasText(request.getNameEn()) ? request.getNameEn().trim() : null)
                .set(SysMenu::getPath, StringUtils.hasText(request.getPath()) ? request.getPath().trim() : null)
                .set(SysMenu::getComponent, StringUtils.hasText(request.getComponent()) ? request.getComponent().trim() : null)
                .set(SysMenu::getIcon, StringUtils.hasText(request.getIcon()) ? request.getIcon().trim() : null)
                .set(SysMenu::getType, request.getType())
                .set(SysMenu::getActions, JsonUtils.toJson(CollectionUtils.isEmpty(request.getActions()) ? List.of() : request.getActions()))
                .set(SysMenu::getUpdatedBy, operatorResolver.currentOperatorName());
        if (request.getSort() != null) {
            updateWrapper.set(SysMenu::getSort, request.getSort());
        }
        if (request.getStatus() != null) {
            updateWrapper.set(SysMenu::getStatus, request.getStatus());
        }
        int affected = sysMenuMapper.update(null, updateWrapper);
        log.info("更新菜单 id={}, 影响行数={}", id, affected);

        // 菜单结构/启用变更影响所有实例的权限快照，统一递增 revision
        permissionService.evictAll();

        // 重新查询返回最新数据
        SysMenu updated = requireMenu(id);
        return MenuVO.from(updated);
    }

    @Override
    public void updateStatus(Long id, Integer status) {
        requireSuperAdmin("啟用/停用菜單");
        SysMenu menu = requireMenu(id);
        menu.setStatus(status);
        menu.setUpdatedBy(operatorResolver.currentOperatorName());
        sysMenuMapper.updateById(menu);
        // 启用/停用改变可访问菜单集，需要失效缓存
        permissionService.evictAll();
    }

    @Override
    @Transactional
    public void delete(Long id) {
        requireSuperAdmin("刪除菜單");
        requireMenu(id);
        Long childCount = sysMenuMapper.selectCount(
                new LambdaQueryWrapper<SysMenu>().eq(SysMenu::getParentId, id));
        if (childCount != null && childCount > 0) {
            throw new BusinessException("該菜單存在子菜單，請先刪除子菜單");
        }
        sysMenuMapper.deleteById(id);
        // 删除后历史菜单授权失效，同样递增 revision
        permissionService.evictAll();
    }

    /**
     * 内置超管判定。菜单结构变更（Key / 上级 / 路径 / 类型 / 图标 / 排序 / 状态 / 新增 / 删除）
     * 只允许内置 admin 角色执行。
     * <p>为什么必须在服务端做：前端隐藏「高級設置」入口只是防误点，不是安全边界——
     * 直接调 PUT /api/menus/{id} 就能绕过。菜单 Key 是 sys_role_menu 的授权锚点，
     * 改错一个字符会让该菜单的存量授权整体失效。
     */
    private void requireSuperAdmin(String action) {
        SysUser user = operatorResolver.currentUser();
        if (!operatorResolver.isAdmin(user)) {
            throw new PermissionDeniedException("menu-config", action);
        }
    }

    /**
     * 非内置超管编辑菜单时，除名称外的结构字段必须与库中现值完全一致。
     * <p>前端行内改名会把整条记录原样回传（含 menuKey/path/actions 等），
     * 因此这里逐字段比对：只有真正漂移的字段才拒绝，避免把「没改」误判成「改了」。
     * <p>sort / status 传 null 表示「不修改」（沿用 update 语句的条件 set 语义），不计入漂移。
     */
    private void requireNameOnlyChange(SysMenu existing, MenuRequest request) {
        SysUser user = operatorResolver.currentUser();
        if (operatorResolver.isAdmin(user)) {
            return;
        }
        List<String> drifted = new ArrayList<>();
        if (!trimmedEqual(existing.getMenuKey(), request.getMenuKey())) {
            drifted.add("菜單 Key");
        }
        if (!Objects.equals(existing.getParentId(), normalizeParentId(request.getParentId()))) {
            drifted.add("上級菜單");
        }
        if (!blankEqual(existing.getPath(), request.getPath())) {
            drifted.add("路由路徑");
        }
        if (!blankEqual(existing.getComponent(), request.getComponent())) {
            drifted.add("前端組件");
        }
        if (!blankEqual(existing.getIcon(), request.getIcon())) {
            drifted.add("圖標");
        }
        if (!Objects.equals(existing.getType(), request.getType())) {
            drifted.add("菜單類型");
        }
        if (request.getSort() != null && !Objects.equals(existing.getSort(), request.getSort())) {
            drifted.add("排序");
        }
        if (request.getStatus() != null && !Objects.equals(existing.getStatus(), request.getStatus())) {
            drifted.add("狀態");
        }
        if (!sameActions(existing.getActions(), request.getActions())) {
            drifted.add("可用操作");
        }
        if (!drifted.isEmpty()) {
            throw new BusinessException("僅超級管理員可修改菜單結構字段：" + String.join("、", drifted)
                    + "；普通管理員僅可修改菜單名稱");
        }
    }

    /** null 安全的首尾空白比较（menuKey 等入库前会 trim） */
    private boolean trimmedEqual(String stored, String incoming) {
        return Objects.equals(stored == null ? null : stored.trim(),
                incoming == null ? null : incoming.trim());
    }

    /** 空串与 null 视为等值：前端「清空」与「未传」在库里都是 NULL */
    private boolean blankEqual(String stored, String incoming) {
        String left = StringUtils.hasText(stored) ? stored.trim() : null;
        String right = StringUtils.hasText(incoming) ? incoming.trim() : null;
        return Objects.equals(left, right);
    }

    /** 动作集合比较：顺序无关，库里存的是 JSON 数组文本 */
    private boolean sameActions(String storedJson, List<String> incoming) {
        Set<String> storedSet = new HashSet<>(JsonUtils.parseStringList(storedJson));
        Set<String> incomingSet = incoming == null ? Set.of() : new HashSet<>(incoming);
        return storedSet.equals(incomingSet);
    }

    /** 构建菜单树, 父菜单在前、同级按 sort 排序 */
    private List<MenuVO> buildTree(List<SysMenu> menus) {
        if (CollectionUtils.isEmpty(menus)) {
            return List.of();
        }
        Map<Long, MenuVO> voMap = menus.stream()
                .collect(Collectors.toMap(SysMenu::getId, MenuVO::from, (a, b) -> a));
        List<MenuVO> roots = new ArrayList<>();
        for (SysMenu menu : menus) {
            MenuVO vo = voMap.get(menu.getId());
            if (isTopLevel(menu.getParentId())) {
                roots.add(vo);
            } else {
                MenuVO parent = voMap.get(menu.getParentId());
                if (parent != null) {
                    parent.getChildren().add(vo);
                } else {
                    // 父节点缺失时作为顶层展示, 避免数据异常导致菜单丢失
                    roots.add(vo);
                }
            }
        }
        roots.sort(Comparator.comparing(MenuVO::getSort, Comparator.nullsLast(Integer::compareTo))
                .thenComparing(MenuVO::getId));
        for (MenuVO root : roots) {
            sortChildren(root);
        }
        return roots;
    }

    private void sortChildren(MenuVO parent) {
        if (CollectionUtils.isEmpty(parent.getChildren())) {
            return;
        }
        parent.getChildren().sort(
                Comparator.comparing(MenuVO::getSort, Comparator.nullsLast(Integer::compareTo))
                        .thenComparing(MenuVO::getId));
        parent.getChildren().forEach(this::sortChildren);
    }

    /** 校验父菜单合法性并防止成环 */
    private void validateParent(Long parentId, Long currentId) {
        if (isTopLevel(parentId)) {
            return;
        }
        SysMenu parent = sysMenuMapper.selectById(parentId);
        if (parent == null) {
            throw new BusinessException("上級菜單不存在");
        }
        if (currentId != null && Objects.equals(parentId, currentId)) {
            throw new BusinessException("上級菜單不能選擇自身");
        }
        // 防止将父菜单设置为自己的后代节点
        if (currentId != null) {
            Long cursor = parent.getParentId();
            while (cursor != null) {
                if (Objects.equals(cursor, currentId)) {
                    throw new BusinessException("上級菜單不能選擇自身或其下級菜單");
                }
                SysMenu ancestor = sysMenuMapper.selectById(cursor);
                cursor = ancestor == null ? null : ancestor.getParentId();
            }
        }
    }

    /** menuKey 唯一性校验 */
    private void requireMenuKeyUnique(String menuKey, Long excludeId) {
        if (!StringUtils.hasText(menuKey)) {
            return;
        }
        LambdaQueryWrapper<SysMenu> wrapper =
                new LambdaQueryWrapper<SysMenu>().eq(SysMenu::getMenuKey, menuKey.trim());
        if (excludeId != null) {
            wrapper.ne(SysMenu::getId, excludeId);
        }
        Long count = sysMenuMapper.selectCount(wrapper);
        if (count != null && count > 0) {
            throw new BusinessException("菜單標識已存在");
        }
    }

    private SysMenu requireMenu(Long id) {
        SysMenu menu = sysMenuMapper.selectById(id);
        if (menu == null) {
            throw new BusinessException("菜單不存在");
        }
        return menu;
    }

    /** 顶级菜单的 parentId 归一化为 null */
    private Long normalizeParentId(Long parentId) {
        return isTopLevel(parentId) ? null : parentId;
    }

    private boolean isTopLevel(Long parentId) {
        return parentId == null || parentId == 0L;
    }
}
