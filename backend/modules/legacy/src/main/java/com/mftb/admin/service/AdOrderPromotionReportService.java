/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdOrderDetailVO;
import com.mftb.admin.dto.AdOrderPromotionReportVO;
import com.mftb.admin.dto.AdOrderPromotionReportVO.PromotionRecord;
import com.mftb.admin.entity.AdOrderPromoSnapshot;
import com.mftb.admin.mapper.AdOrderPromoSnapshotMapper;
import com.mftb.admin.service.support.AdPromotionReportBuilder;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Objects;

/** 授权后的读模型物化，不触碰订单、投放消费或财务账本。 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AdOrderPromotionReportService {
    private final AdOrderService orderService;
    private final AdOrderPromoSnapshotMapper mapper;
    private final ObjectMapper json;
    @Value("${ad.promotion.mock-enabled:true}")
    private boolean mockEnabled = true;
    private Clock clock = Clock.system(ZoneId.of("Asia/Macau"));

    @Transactional
    public AdOrderPromotionReportVO report(String orderNo) {
        AdOrderDetailVO order = orderService.detail(orderNo); // 先鉴权，未授权时不能查询或生成快照
        AdOrderPromoSnapshot existing = mapper.find(order.getId());
        if (existing != null && "REAL".equals(existing.getSource())) return view(order, existing);
        if (!mockEnabled) return empty(order);
        LocalDateTime now = LocalDateTime.now(clock);
        String eligibility = AdPromotionReportBuilder.eligibilityKey(order, now);
        if (existing != null && (terminal(order) || Objects.equals(existing.getEligibilityKey(), eligibility))) return view(order, existing);
        if (existing == null) {
            AdOrderPromotionReportVO data = empty(order);
            data.setRecords(AdPromotionReportBuilder.appendMock(order, List.of(), now));
            data.setSummary(AdPromotionReportBuilder.summarize(order, data.getRecords()));
            mapper.insertIfAbsent(snapshot(order, "MOCK", 1, eligibility, data, now));
            // 并发初始化必须重读实际落库值，不能返回本线程刚生成的另一份数据。
            existing = mapper.current(order.getId());
            if (existing == null) throw new BusinessException("推廣數據保存失敗");
        } else {
            existing = mapper.current(order.getId());
        }
        if ("REAL".equals(existing.getSource()) || terminal(order) || Objects.equals(existing.getEligibilityKey(), eligibility)) return view(order, existing);
        AdOrderPromotionReportVO data = decode(existing.getPayload());
        data.setRecords(AdPromotionReportBuilder.appendMock(order, data.getRecords(), now));
        data.setSummary(AdPromotionReportBuilder.summarize(order, data.getRecords()));
        AdOrderPromoSnapshot fresh = snapshot(order, "MOCK", existing.getDataVersion() + 1, eligibility, data, now);
        if (mapper.replace(fresh, existing.getDataVersion()) != 1) throw new BusinessException(409, "推廣數據版本已更新，請重試");
        return view(order, mapper.current(order.getId()));
    }

    /** 内部采集接入点，不暴露 HTTP 写接口；REAL 全量替换不得由客户端提交。 */
    @Transactional
    public AdOrderPromotionReportVO replaceWithReal(String orderNo, long expectedVersion, List<PromotionRecord> records) {
        AdOrderDetailVO order = orderService.detail(orderNo);
        LocalDateTime now = LocalDateTime.now(clock);
        // 防止校验改变调用方对象，JSON 复制后只处理快照读模型。
        AdOrderPromotionReportVO input = new AdOrderPromotionReportVO();
        input.setRecords(records);
        List<PromotionRecord> owned = decode(encode(input)).getRecords();
        AdPromotionReportBuilder.validateReal(order, owned, now);
        AdOrderPromoSnapshot current = mapper.current(order.getId());
        if ((current == null && expectedVersion != 0) || (current != null && current.getDataVersion() != expectedVersion))
            throw new BusinessException(409, "推廣數據版本不一致");
        AdOrderPromotionReportVO data = empty(order);
        data.setRecords(owned);
        data.setSummary(AdPromotionReportBuilder.summarize(order, owned));
        AdOrderPromoSnapshot fresh = snapshot(order, "REAL", expectedVersion + 1, "REAL", data, now);
        int written = current == null ? mapper.insertIfAbsent(fresh) : mapper.replace(fresh, expectedVersion);
        if (written != 1) throw new BusinessException(409, "推廣數據版本已更新，請重試");
        log.info("推广报告替换审计 orderNo={} source=REAL previousVersion={} dataVersion={} rows={}",
                orderNo, expectedVersion, expectedVersion + 1, owned.size());
        return view(order, mapper.current(order.getId()));
    }

    private static boolean terminal(AdOrderDetailVO order) {
        return order.getStatus() != null && order.getStatus() >= 4;
    }

    private AdOrderPromoSnapshot snapshot(AdOrderDetailVO order, String source, long version, String key,
                                          AdOrderPromotionReportVO data, LocalDateTime now) {
        AdOrderPromoSnapshot s = new AdOrderPromoSnapshot();
        s.setOrderId(order.getId()); s.setSource(source); s.setSchemaVersion(1); s.setDataVersion(version);
        s.setGeneratorVersion("MOCK".equals(source) ? AdPromotionReportBuilder.VERSION : null);
        s.setEligibilityKey(key); s.setPayload(encode(data)); s.setGeneratedAt(now); s.setUpdatedAt(now);
        return s;
    }

    private AdOrderPromotionReportVO view(AdOrderDetailVO order, AdOrderPromoSnapshot s) {
        if (s == null || s.getSchemaVersion() != 1 || !("MOCK".equals(s.getSource()) || "REAL".equals(s.getSource())))
            throw new BusinessException("推廣數據快照格式不受支持");
        AdOrderPromotionReportVO report = decode(s.getPayload());
        identity(report, order);
        report.setSource(s.getSource()); report.setDataVersion(s.getDataVersion()); report.setGeneratedAt(s.getGeneratedAt());
        return report;
    }

    private AdOrderPromotionReportVO empty(AdOrderDetailVO order) {
        AdOrderPromotionReportVO report = new AdOrderPromotionReportVO();
        identity(report, order); report.setSource("EMPTY");
        report.setSummary(AdPromotionReportBuilder.summarize(order, List.of()));
        return report;
    }

    private static void identity(AdOrderPromotionReportVO report, AdOrderDetailVO order) {
        report.setOrderNo(order.getOrderNo()); report.setAlgoType(order.getAlgoType()); report.setAdName(order.getAdName());
        report.setPricingNo(order.getPricingNo()); report.setBrand(order.getBrand()); report.setChannel(order.getChannel());
        report.setStoreName(order.getStoreName());
    }

    private String encode(AdOrderPromotionReportVO report) {
        try {
            String result = json.writeValueAsString(report);
            if (result.length() > 2_000_000) throw new BusinessException("推廣數據超出單次保存上限");
            return result;
        } catch (JsonProcessingException e) {
            throw new BusinessException("推廣數據保存格式錯誤");
        }
    }

    private AdOrderPromotionReportVO decode(String payload) {
        try {
            AdOrderPromotionReportVO value = json.readValue(payload, AdOrderPromotionReportVO.class);
            if (value == null || value.getRecords() == null || value.getSummary() == null) throw new BusinessException("推廣數據快照不完整");
            return value;
        } catch (JsonProcessingException e) {
            throw new BusinessException("推廣數據快照讀取失敗");
        }
    }
}
