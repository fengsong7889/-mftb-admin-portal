/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.AdDisplayConfigSaveRequest;
import com.mftb.admin.dto.AdDisplayConfigVO;
import com.mftb.admin.service.AdDisplayConfigService;
import com.mftb.admin.service.impl.AdDisplayAssetService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Map;

/**
 * 广告展示配置接口（销售定价卡片「广告设置」面板）
 * <p>
 * 权限与其它广告定价接口同口径：主菜单 ad-sales，销售定价菜单 promotion-waterfall 作为备选，
 * 因此只持有销售定价菜单权限的运营同样可读写。
 */
@RestController
@RequestMapping("/api/ad/display-config")
@RequiredArgsConstructor
public class AdDisplayConfigController {

    private final AdDisplayConfigService configService;
    private final AdDisplayAssetService assetService;

    /**
     * 读取某张卡片（广告类型 × 频道）的展示配置
     * <p>anyOf 必须含 promotion-sales-config：商家员工只持有店鋪經營（seller）系统的菜单，
     * ad-sales / promotion-waterfall 都是 ads 系统，不在商家可授白名单内——不补这一条，
     * 商家端「店鋪隨心推」拿不到展示配置，销售定价配好的封面图/宣传语在商家侧永远不生效。
     * 只放开只读，保存与上传仍限平台运营。
     */
    @GetMapping("/{algoType}/{channel}")
    @RequirePermission(menu = "ad-sales", anyOf = {"promotion-waterfall", "promotion-sales-config"})
    public Result<AdDisplayConfigVO> get(@PathVariable Integer algoType,
                                         @PathVariable Integer channel,
                                         @RequestParam(required = false) String brand) {
        return Result.success(configService.get(algoType, channel, brand));
    }

    /** 按频道列出已登记配置（广告销售卡片置灰停售广告用；商家侧渲染卡片也靠它） */
    @GetMapping("/list")
    @RequirePermission(menu = "ad-sales", anyOf = {"promotion-waterfall", "promotion-sales-config"})
    public Result<List<AdDisplayConfigVO>> list(@RequestParam(required = false) Integer channel,
                                                @RequestParam(required = false) String brand) {
        return Result.success(configService.listByChannel(channel, brand));
    }

    /** 保存某张卡片的展示配置（总开关 / 三张图 / 宣传语） */
    @PutMapping("/{algoType}/{channel}")
    @RequirePermission(menu = "ad-sales", action = "edit", anyOf = "promotion-waterfall")
    public Result<AdDisplayConfigVO> save(@PathVariable Integer algoType,
                                          @PathVariable Integer channel,
                                          @RequestParam(required = false) String brand,
                                          @Valid @RequestBody AdDisplayConfigSaveRequest request) {
        return Result.success(configService.save(algoType, channel, brand, request));
    }

    /** 上传展示图，返回 object_key（业务表只存键，不存外链） */
    @PostMapping("/upload")
    @RequirePermission(menu = "ad-sales", action = "edit", anyOf = "promotion-waterfall")
    public Result<Map<String, String>> upload(@RequestParam("file") MultipartFile file) {
        return Result.success(Map.of("objectKey", assetService.upload(file)));
    }

    /**
     * 读取展示图字节（需登录鉴权，前端以 blob 渲染）
     * <p>与 /list 同口径放开只读：商家侧卡片要取封面图。本接口按 objectKey 取物，
     * 不做集团/门店归属过滤（key 由上传时生成的哈希不可枚举），因此只给读能力，
     * 不得顺手把保存/上传也接到商家菜单上。
     */
    @GetMapping("/asset")
    @RequirePermission(menu = "ad-sales", anyOf = {"promotion-waterfall", "promotion-sales-config"})
    public ResponseEntity<InputStreamResource> asset(@RequestParam("key") String key) {
        return assetService.open(key);
    }
}
