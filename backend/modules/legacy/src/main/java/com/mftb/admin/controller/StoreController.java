package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.OptionVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.dto.StoreBdVO;
import com.mftb.admin.dto.StoreBindBdRequest;
import com.mftb.admin.dto.StoreDataConfigDTO;
import com.mftb.admin.dto.StoreQuery;
import com.mftb.admin.dto.StoreRequest;
import com.mftb.admin.dto.StoreVO;
import com.mftb.admin.service.StoreDataConfigService;
import com.mftb.admin.service.StoreService;
import com.mftb.admin.security.StoreScopeGuard;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 门店接口
 */
@RestController
@RequestMapping("/api/stores")
@RequiredArgsConstructor
public class StoreController {

    private final StoreService storeService;
    private final StoreDataConfigService storeDataConfigService;
    private final StoreScopeGuard storeScopeGuard;

    /**
     * 分页查询门店（集团ID/名称、门店ID/名称、资产品牌、业务频道、最后更新人、最后更新时间、创建时间）
     * <p>只读查询：主锚点是「門店列表」（store-info-list）。它还被「廣告投放-購買廣告」各選擇頁
     * （人氣商家/金字招牌/新店/盤活復蘇）用於門店檢索下拉，故權限不足時回退校驗 ad-sales 查看權限
     * （OR 語義，默認仍拒絕）。原主锚点 store-delivery 已随「外賣到家/團購到店」两个门店视图菜单下线，
     * 菜单不在了，锚点留着只会让非管理员一律 403。
     */
    @GetMapping
    @RequirePermission(menu = "store-info-list", anyOf = {"ad-sales", "promotion-sales-config", "promotion-sales-insights"})
    public Result<PageResult<StoreVO>> list(StoreQuery query) {
        // 门店范围统一由 StoreScopeGuard 收敛：商家=关联门店；平台员工=授权门店（未配置门店授权时回退授权集团）；超管不限制
        query.setStoreIds(storeScopeGuard.allowedStoreIds());
        return Result.success(storeService.list(query));
    }

    /**
     * 按集团查询门店（下拉选项用）
     * <p>只读下拉数据源，被多个业务页复用，所以锚点必须涵盖每一个消费方：
     * 主锚点 store-info-list（門店列表），回退 merchant-employee-account（员工账号绑定门店）、
     * gift-detail / gift-exclusive / gift-consume-detail（赠送管理三个页的集团→门店级联）。
     * 缺赠送三个锚点时，只持有「推廣贈送」的角色一进「新增赠送」选完集团就报
     * 「没有 [store-info-list] 的[查看]权限」（生产事件 MF00002，2026-12-26）——
     * 门店列表是商家中台的菜单，不该成为赠送业务的前置条件。
     * <p>放宽入口的同时按 StoreScopeGuard 收敛门店：只下发当前账号数据授权内的门店，
     * 与提交赠送时 requireGroup/requireStore 的归属校验同一口径（否则下拉里会消失能选、提交被拒的门店）。
     */
    @GetMapping("/by-group/{groupId}")
    @RequirePermission(menu = "store-info-list", anyOf = {
            "merchant-employee-account", "gift-detail", "gift-exclusive", "gift-consume-detail"})
    public Result<List<StoreVO>> listByGroup(@PathVariable Long groupId) {
        return Result.success(storeService.listByGroupId(groupId, storeScopeGuard.allowedStoreIds()));
    }

    /** 按集团编码+品牌查询门店下拉选项（充值扣款门店用） */
    @GetMapping("/by-group-code")
    @RequirePermission(menu = "store-info-list")
    public Result<List<OptionVO>> listByGroupCode(@RequestParam String groupCode,
                                                   @RequestParam(required = false) String brand) {
        return Result.success(storeService.listByGroupCode(groupCode, brand));
    }

    /** 门店ID/名称搜索下拉选项 */
    @GetMapping("/options")
    @RequirePermission(menu = "store-info-list", anyOf = "delivery-order-list")
    public Result<List<OptionVO>> options(@RequestParam(required = false) String keyword) {
        return Result.success(storeService.searchOptions(keyword));
    }

    /** 门店最后更新人搜索下拉选项 */
    @GetMapping("/updated-by-options")
    @RequirePermission(menu = "store-info-list")
    public Result<List<OptionVO>> updatedByOptions(@RequestParam(required = false) String keyword) {
        return Result.success(storeService.searchUpdatedByOptions(keyword));
    }

    /** 按集团ID（group_code）查询集团下门店已绑定的BD选项（推广金充值归属BD用） */
    @GetMapping("/bd-options")
    @RequirePermission(menu = "store-info-list", anyOf = "promotion-sales-config")
    public Result<List<OptionVO>> bdOptions(@RequestParam String groupCode) {
        storeScopeGuard.assertGroupAllowed(groupCode);
        return Result.success(storeService.listBdOptionsByGroupCode(groupCode, storeScopeGuard.allowedStoreIds()));
    }

    /** 新增门店 */
    @PostMapping
    @RequirePermission(menu = "store-info-list", action = "create")
    public Result<StoreVO> create(@Valid @RequestBody StoreRequest request) {
        return Result.success("門店創建成功", storeService.create(request));
    }

    /** 编辑门店 */
    @PutMapping("/{id}")
    @RequirePermission(menu = "store-info-list", action = "edit")
    public Result<StoreVO> update(@PathVariable Long id, @Valid @RequestBody StoreRequest request) {
        return Result.success("門店信息已更新", storeService.update(id, request));
    }

    /** 查询门店已绑定的BD列表（含部门/职位/职级） */
    @GetMapping("/{id}/bds")
    @RequirePermission(menu = "store-info-list")
    public Result<List<StoreBdVO>> listBds(@PathVariable Long id) {
        return Result.success(storeService.listBds(id));
    }

    /** 新增绑定BD */
    @PostMapping("/{id}/bds")
    @RequirePermission(menu = "store-info-list", action = "edit")
    public Result<StoreBdVO> addBd(@PathVariable Long id, @RequestBody StoreBindBdRequest request) {
        return Result.success("BD綁定成功", storeService.addBd(id, request.getBdEmpId()));
    }

    /** 解除绑定BD */
    @DeleteMapping("/{id}/bds/{bindId}")
    @RequirePermission(menu = "store-info-list", action = "edit")
    public Result<Void> removeBd(@PathVariable Long id, @PathVariable Long bindId) {
        storeService.removeBd(id, bindId);
        return Result.success("BD已解綁", null);
    }

    /** 删除门店 */
    @DeleteMapping("/{id}")
    @RequirePermission(menu = "store-info-list", action = "delete")
    public Result<Void> delete(@PathVariable Long id) {
        storeService.delete(id);
        return Result.success("門店已刪除", null);
    }

    /** 查询门店金字招牌数据配置（无配置时系统按门店预生成） */
    @GetMapping("/{id}/data-config")
    @RequirePermission(menu = "store-info-list")
    public Result<StoreDataConfigDTO> getDataConfig(@PathVariable Long id) {
        return Result.success(storeDataConfigService.getConfig(id));
    }

    /** 保存门店金字招牌数据配置 */
    @PutMapping("/{id}/data-config")
    @RequirePermission(menu = "store-info-list", action = "edit")
    public Result<Void> updateDataConfig(@PathVariable Long id, @Valid @RequestBody StoreDataConfigDTO request) {
        storeDataConfigService.updateConfig(id, request);
        return Result.success("配置已保存", null);
    }
}
