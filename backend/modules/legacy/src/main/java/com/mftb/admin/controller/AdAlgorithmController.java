package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.AdAlgorithmBusinessConfigRequest;
import com.mftb.admin.dto.AdAlgorithmRequest;
import com.mftb.admin.dto.AdAlgorithmQuery;
import com.mftb.admin.dto.AdAlgorithmVO;
import com.mftb.admin.dto.AdAlgorithmRevisionVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.dto.AdRevisionPublishDTO;
import com.mftb.admin.dto.StatusUpdateDTO;
import com.mftb.admin.service.AdAlgorithmRevisionService;
import com.mftb.admin.service.AdAlgorithmService;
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
import java.util.Map;

/**
 * 推广算法库接口
 */
@RestController
@RequestMapping("/api/ad/algorithms")
@RequiredArgsConstructor
public class AdAlgorithmController {

    private final AdAlgorithmService algorithmService;
    private final AdAlgorithmRevisionService revisionService;

    /** 算法分页查询 */
    @GetMapping
    @RequirePermission(menu = "promotion-algorithm", anyOf = "promotion-sales-config")
    public Result<PageResult<AdAlgorithmVO>> page(@Valid AdAlgorithmQuery query) {
        return Result.success(algorithmService.query(query));
    }

    /**
     * 某算法类型下「已配置启用中定价」的業務頻道列表（購買页「品牌→頻道→算法」级联用）。
     * <p>真值来自各定價表，算法自身的頻道字段存量大量为空，不能当数据源。
     */
    @GetMapping("/channels")
    @RequirePermission(menu = "promotion-algorithm", anyOf = "promotion-sales-config")
    public Result<List<Integer>> activeChannels(
            @RequestParam Integer algoType,
            @RequestParam(required = false) String brand) {
        return Result.success(algorithmService.listActiveChannels(algoType, brand));
    }

    /** 算法详情 */
    @GetMapping("/{id}")
    @RequirePermission(menu = "promotion-algorithm")
    public Result<AdAlgorithmVO> detail(@PathVariable Long id) {
        return Result.success(algorithmService.detail(id));
    }

    /** 按算法ID（algoCode）获取算法名称与状态（自然流量「活动加分」配置联动用） */
    @GetMapping("/by-code/{algoCode}")
    @RequirePermission(menu = "promotion-algorithm")
    public Result<AdAlgorithmVO> getByCode(@PathVariable String algoCode) {
        return Result.success(algorithmService.getByCode(algoCode));
    }

    /** 新增算法 */
    @PostMapping
    @RequirePermission(menu = "promotion-algorithm", action = "create")
    public Result<AdAlgorithmVO> create(@Valid @RequestBody AdAlgorithmRequest request) {
        return Result.success("算法新增成功", algorithmService.create(request));
    }

    /** 编辑算法 */
    @PutMapping("/{id}")
    @RequirePermission(menu = "promotion-algorithm", action = "edit")
    public Result<AdAlgorithmVO> update(@PathVariable Long id, @Valid @RequestBody AdAlgorithmRequest request) {
        return Result.success("算法更新成功", algorithmService.update(id, request));
    }

    /** 按业务保存交互式推荐配置，只更新当前记录的唯一业务块。 */
    @PutMapping("/{id}/business-config")
    @RequirePermission(menu = "promotion-algorithm", action = "edit")
    public Result<AdAlgorithmVO> updateBusinessConfig(@PathVariable Long id,
                                                      @Valid @RequestBody AdAlgorithmBusinessConfigRequest request) {
        return Result.success("業務配置保存成功", algorithmService.updateBusinessConfig(id, request));
    }

    /** 启用/停用 */
    @PutMapping("/{id}/status")
    @RequirePermission(menu = "promotion-algorithm", action = "edit")
    public Result<Void> updateStatus(@PathVariable Long id, @RequestBody StatusUpdateDTO dto) {
        algorithmService.updateStatus(id, dto.getStatus());
        return Result.success();
    }

    /** 删除算法 */
    @DeleteMapping("/{id}")
    @RequirePermission(menu = "promotion-algorithm", action = "delete")
    public Result<Void> delete(@PathVariable Long id) {
        algorithmService.delete(id);
        return Result.success();
    }

    /** 发布交互式相似推荐算法的不可变版本（expectedRevision 冲突返回 409） */
    @PostMapping("/{id}/revisions")
    @RequirePermission(menu = "promotion-algorithm", action = "create")
    public Result<AdAlgorithmRevisionVO> publishRevision(@PathVariable Long id,
                                                       @RequestBody(required = false) AdRevisionPublishDTO dto) {
        return Result.success("算法版本發布成功",
                revisionService.publish(id, dto == null ? null : dto.getExpectedRevision()));
    }

    /** 算法不可变版本列表（倒序） */
    @GetMapping("/{id}/revisions")
    @RequirePermission(menu = "promotion-algorithm")
    public Result<List<AdAlgorithmRevisionVO>> revisions(@PathVariable Long id) {
        return Result.success(revisionService.list(id));
    }

    /** 查询引用该算法的瀑布流配置列表 */
    @GetMapping("/{id}/waterfall-references")
    @RequirePermission(menu = "promotion-algorithm")
    public Result<List<Map<String, Object>>> waterfallReferences(@PathVariable Long id) {
        return Result.success(algorithmService.findWaterfallReferences(id));
    }
}
