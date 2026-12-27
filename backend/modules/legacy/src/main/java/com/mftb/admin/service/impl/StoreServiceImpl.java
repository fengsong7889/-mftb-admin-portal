package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.constant.SettleStatus;
import com.mftb.admin.constant.StoreCategory;
import com.mftb.admin.dto.OptionVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.dto.StoreBdVO;
import com.mftb.admin.dto.StoreQuery;
import com.mftb.admin.dto.StoreRequest;
import com.mftb.admin.dto.StoreVO;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.BizStoreBd;
import com.mftb.admin.entity.GroupbuyDistrict;
import com.mftb.admin.entity.GroupbuyFacility;
import com.mftb.admin.entity.GroupbuyStoreCategory;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreBdMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.GroupbuyDistrictMapper;
import com.mftb.admin.mapper.GroupbuyFacilityMapper;
import com.mftb.admin.mapper.GroupbuyStoreCategoryMapper;
import com.mftb.admin.mapper.SysUserMapper;
import com.mftb.admin.service.StoreService;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 门店服务实现
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class StoreServiceImpl implements StoreService {

    /** 门店ID前缀（系统自增，如 MD00001） */
    private static final String STORE_CODE_PREFIX = "MD";

    /** 搜索下拉框返回的最大选项数 */
    private static final int OPTION_LIMIT = 50;

    /** 业务频道码值白名单：1=美食外卖 2=超市百货 3=团购到店 */
    private static final Set<String> BIZ_CHANNEL_CODES = Set.of("1", "2", "3");

    /** 时段码值：1=早餐 2=午餐 3=下午茶 4=晚餐 5=宵夜 */
    private static final Set<Integer> PERIOD_CODES = Set.of(1, 2, 3, 4, 5);

    /** 门店分组白名单（平台运营分组 A~F；商家中台批次1） */
    private static final Set<String> STORE_GROUPS = Set.of("A", "B", "C", "D", "E", "F");

    /** 门店币种白名单：MOP=澳門幣 / HKD=港幣 / CNY=人民幣 */
    private static final Set<String> CURRENCIES = Set.of("MOP", "HKD", "CNY");

    /** 入驻状态白名单：1=已入驻 2=未入驻 3=申請中（真源见 SettleStatus） */
    private static final Set<Integer> SETTLE_STATUSES = SettleStatus.ALL;
    private static final int SETTLE_STATUS_UNSETTLED = SettleStatus.UNSETTLED;

    /** 门店状态 / 营业状态白名单：两者语义不同（合作与否 vs 当天是否开门），各自 1/2 */
    private static final Set<Integer> STORE_STATUSES = Set.of(1, 2);
    private static final Set<Integer> BUSINESS_STATUSES = Set.of(1, 2);

    /** 签约状态：1=已签约（存在生效中合同） 2=未签约 */
    private static final int SIGN_STATUS_SIGNED = 1;
    private static final int SIGN_STATUS_UNSIGNED = 2;

    /** 近7天客单价的统计窗口（与源系统「近7天」口径一致，含今天共 7 天） */
    private static final int AVG_TICKET_DAYS = 7;

    private static final BigDecimal LNG_MIN = new BigDecimal("-180");
    private static final BigDecimal LNG_MAX = new BigDecimal("180");
    private static final BigDecimal LAT_MIN = new BigDecimal("-90");
    private static final BigDecimal LAT_MAX = new BigDecimal("90");

    private final BizStoreMapper storeMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final BizStoreBdMapper bdMapper;
    private final GroupbuyDistrictMapper gbDistrictMapper;
    private final GroupbuyFacilityMapper gbFacilityMapper;
    private final GroupbuyStoreCategoryMapper gbCategoryMapper;
    private final SysUserMapper userMapper;
    private final OperatorResolver operatorResolver;
    private final JdbcTemplate jdbcTemplate;
    private final BizSeqService bizSeqService;

    @Override
    public PageResult<StoreVO> list(StoreQuery query) {
        Map<Long, BizMerchantGroup> groupMap = getGroupMap();

        LambdaQueryWrapper<BizStore> wrapper = new LambdaQueryWrapper<>();
        // 商家数据范围（S4）：限定在账号关联门店内。空集合表示「无任何门店」，直接空页，
        // 绝不能因为 in() 为空而退化成「不过滤」
        if (query.getStoreIds() != null) {
            if (query.getStoreIds().isEmpty()) {
                return new PageResult<>(List.of(), 0L);
            }
            wrapper.in(BizStore::getId, query.getStoreIds());
        }
        if (query.getGroupId() != null) {
            wrapper.eq(BizStore::getGroupId, query.getGroupId());
        }
        // 集团ID/名称为集团表字段，先筛出命中的集团再按集团ID过滤门店
        if (StringUtils.hasText(query.getGroupKeyword())) {
            Set<Long> groupIds = matchGroupIds(groupMap, query.getGroupKeyword().trim());
            if (groupIds.isEmpty()) {
                return new PageResult<>(List.of(), 0L);
            }
            wrapper.in(BizStore::getGroupId, groupIds);
        }
        if (StringUtils.hasText(query.getKeyword())) {
            String kw = query.getKeyword().trim();
            wrapper.and(w -> w.like(BizStore::getStoreCode, kw)
                    .or().like(BizStore::getStoreName, kw));
        }
        if (StringUtils.hasText(query.getBrand())) {
            wrapper.like(BizStore::getBrand, query.getBrand());
        }
        // 入驻状态精确分流（商家入駐 / 未入駐商家 两个视图）
        wrapper.eq(query.getSettleStatus() != null, BizStore::getSettleStatus, query.getSettleStatus());
        if (StringUtils.hasText(query.getBizChannel())) {
            wrapper.like(BizStore::getBizChannel, query.getBizChannel());
        }
        // 主营业务类型按码值精确判定（FIND_IN_SET），不用 LIKE：避免 "1" 误配 "11" 之类脏值。
        if (StringUtils.hasText(query.getBizType())) {
            String bizType = query.getBizType().trim();
            if ("delivery".equals(bizType)) {
                wrapper.and(w -> w.apply("FIND_IN_SET({0}, biz_channel) > 0", "1")
                        .or().apply("FIND_IN_SET({0}, biz_channel) > 0", "2"));
            } else if ("groupBuy".equals(bizType)) {
                wrapper.apply("FIND_IN_SET({0}, biz_channel) > 0", "3");
            } else if ("superMarket".equals(bizType)) {
                // 超市百货视图只取频道 2。delivery 视图刻意含 1|2，因为源系统「到家業務」本就管两条频道；
                // 两个口径不同不能复用同一个值，否则超市列表会把纯外卖门店也算进来。
                wrapper.apply("FIND_IN_SET({0}, biz_channel) > 0", "2");
            } else {
                throw new BusinessException(422, "非法的業務類型: " + bizType);
            }
        }
        if (StringUtils.hasText(query.getUpdatedBy())) {
            wrapper.like(BizStore::getUpdatedBy, query.getUpdatedBy().trim());
        }
        wrapper.ge(query.getUpdatedFrom() != null, BizStore::getUpdatedAt, query.updatedFromTime())
                .lt(query.getUpdatedTo() != null, BizStore::getUpdatedAt, query.updatedToTime())
                .ge(query.getCreatedFrom() != null, BizStore::getCreatedAt, query.createdFromTime())
                .lt(query.getCreatedTo() != null, BizStore::getCreatedAt, query.createdToTime());
        wrapper.orderByAsc(BizStore::getId);

        long p = PageResult.normalizePage(query.getPage());
        long sz = PageResult.normalizeSize(query.getSize());
        Page<BizStore> pageResult = storeMapper.selectPage(new Page<>(p, sz), wrapper);

        List<StoreVO> records = pageResult.getRecords().stream()
                .map(s -> {
                    BizMerchantGroup group = groupMap.get(s.getGroupId());
                    return StoreVO.from(s,
                            group != null ? group.getGroupCode() : "",
                            group != null ? group.getGroupName() : "");
                })
                .toList();

        attachBdList(records);
        fillBusinessViewFields(records);
        return new PageResult<>(records, pageResult.getTotal());
    }

    /** 按集团ID/名称模糊匹配集团主键 */
    private Set<Long> matchGroupIds(Map<Long, BizMerchantGroup> groupMap, String keyword) {
        String kw = keyword.toLowerCase();
        return groupMap.values().stream()
                .filter(g -> (g.getGroupCode() != null && g.getGroupCode().toLowerCase().contains(kw))
                        || (g.getGroupName() != null && g.getGroupName().toLowerCase().contains(kw)))
                .map(BizMerchantGroup::getId)
                .collect(Collectors.toSet());
    }

    @Override
    public List<StoreVO> listByGroupId(Long groupId, List<Long> storeIds) {
        LambdaQueryWrapper<BizStore> wrapper = new LambdaQueryWrapper<>();
        if (groupId != null) {
            wrapper.eq(BizStore::getGroupId, groupId);
        }
        // 数据范围（与 list() 同一口径）：null=不限制（超管）；空集合=无任何可见门店。
        // 不能因为 in() 传了空集合就退化成「不过滤」，那会把全量门店当成兜底发出去。
        if (storeIds != null) {
            if (storeIds.isEmpty()) {
                return List.of();
            }
            wrapper.in(BizStore::getId, storeIds);
        }
        wrapper.orderByAsc(BizStore::getId);
        List<BizStore> stores = storeMapper.selectList(wrapper);
        Map<Long, BizMerchantGroup> groupMap = getGroupMap();
        return stores.stream()
                .map(s -> {
                    BizMerchantGroup group = groupMap.get(s.getGroupId());
                    return StoreVO.from(s,
                            group != null ? group.getGroupCode() : "",
                            group != null ? group.getGroupName() : "");
                })
                .toList();
    }

    @Override
    public List<OptionVO> searchOptions(String keyword) {
        LambdaQueryWrapper<BizStore> wrapper = new LambdaQueryWrapper<>();
        if (StringUtils.hasText(keyword)) {
            String kw = keyword.trim();
            wrapper.and(w -> w.like(BizStore::getStoreCode, kw)
                    .or().like(BizStore::getStoreName, kw));
        }
        wrapper.orderByAsc(BizStore::getStoreCode);
        Page<BizStore> page = storeMapper.selectPage(new Page<>(1, OPTION_LIMIT, false), wrapper);
        return page.getRecords().stream()
                .map(s -> new OptionVO(s.getStoreCode(), s.getStoreCode() + " - " + s.getStoreName()))
                .toList();
    }

    @Override
    public List<OptionVO> searchUpdatedByOptions(String keyword) {
        StringBuilder sql = new StringBuilder("SELECT DISTINCT updated_by FROM biz_store "
                + "WHERE deleted = 0 AND updated_by IS NOT NULL AND updated_by <> ''");
        List<Object> params = new ArrayList<>();
        if (StringUtils.hasText(keyword)) {
            sql.append(" AND updated_by LIKE ?");
            params.add("%" + keyword.trim() + "%");
        }
        sql.append(" ORDER BY updated_by LIMIT ").append(OPTION_LIMIT);
        return jdbcTemplate.queryForList(sql.toString(), String.class, params.toArray())
                .stream()
                .map(OptionVO::of)
                .toList();
    }

    @Override
    public StoreVO create(StoreRequest request) {
        requireGroupExists(request.getGroupId());
        BizMerchantGroup group = groupMapper.selectById(request.getGroupId());
        Set<String> channels = resolveChannels(request);
        validatePeriods(channels, request.getMainPeriod(), request.getSecondaryPeriods());

        // 唯一键冲突时最多重试 3 次（序号表与实际表不一致时自动修复）
        int maxRetries = 3;
        for (int attempt = 0; attempt <= maxRetries; attempt++) {
            BizStore store = new BizStore();
            store.setGroupId(request.getGroupId());
            store.setStoreCode(generateStoreCode());
            store.setStoreName(request.getStoreName().trim());
            store.setBrand(request.getBrand());
            store.setBizChannel(request.getBizChannel());
            store.setMainPeriod(request.getMainPeriod());
            store.setSecondaryPeriods(joinPeriods(request.getSecondaryPeriods()));
            store.setLoginAccount(request.getLoginAccount());
            store.setRegion(request.getRegion());
            store.setCategory(normalizeCategory(request.getCategory()));
            store.setAddress(request.getAddress());
            applyExtFields(store, request);
            store.setUpdatedBy(operatorResolver.currentOperatorName());
            store.setDeleted(0);
            try {
                storeMapper.insert(store);
                return StoreVO.from(store, group.getGroupCode(), group.getGroupName());
            } catch (DuplicateKeyException e) {
                if (attempt == maxRetries) {
                    log.error("门店编码生成连续 {} 次冲突，store_code 序列可能严重偏移", maxRetries + 1);
                    throw new BusinessException("門店編碼生成失敗，請聯繫管理員檢查編號序列");
                }
                log.warn("门店编码冲突（第{}次），将重新生成: {}", attempt + 1, e.getMessage());
            }
        }
        // unreachable
        throw new BusinessException("門店創建失敗");
    }

    @Override
    public StoreVO update(Long id, StoreRequest request) {
        BizStore store = requireStore(id);
        requireGroupExists(request.getGroupId());
        Set<String> channels = resolveChannels(request);
        requireHomeChannelUnchanged(store.getBizChannel(), channels);
        validatePeriods(channels, request.getMainPeriod(), request.getSecondaryPeriods());
        // 门店ID 为系统自增编号, 编辑时不允许变更
        store.setGroupId(request.getGroupId());
        store.setStoreName(request.getStoreName().trim());
        store.setBrand(request.getBrand());
        store.setBizChannel(request.getBizChannel());
        store.setMainPeriod(request.getMainPeriod());
        store.setSecondaryPeriods(joinPeriods(request.getSecondaryPeriods()));
        store.setLoginAccount(request.getLoginAccount());
        store.setRegion(request.getRegion());
        store.setCategory(normalizeCategory(request.getCategory()));
        store.setAddress(request.getAddress());
        applyExtFields(store, request);
        store.setUpdatedBy(operatorResolver.currentOperatorName());
        storeMapper.updateById(store);
        BizMerchantGroup group = groupMapper.selectById(request.getGroupId());
        return StoreVO.from(store, group.getGroupCode(), group.getGroupName());
    }

    /**
     * 业务频道解析 + 校验。
     * <p>未入驻门店（settle_status=2）允许尚未开通任何频道：源系统「未入駐商家」就是没有业务归属的门店，
     * 已入驻门店仍保持「至少一个频道」的强校验。一旦存量门店配过到家频道，仍由
     * {@link #requireHomeChannelUnchanged} 拦住“改成未入驻”导致的频道静默丢失。
     */
    private Set<String> resolveChannels(StoreRequest request) {
        boolean unsettled = request.getSettleStatus() != null && request.getSettleStatus() == SETTLE_STATUS_UNSETTLED;
        if (unsettled && !StringUtils.hasText(request.getBizChannel())) {
            return Set.of();
        }
        return validateBizChannels(request.getBizChannel());
    }

    /**
     * 商家中台扩展字段（门店分组/币种/老闆電話/經緯度/证照編號）：校验 + 归一化后写入实体。
     * <p>分组与币种走白名单、經緯度走区间校验，非法值一律 422，不静默丢弃前端传值。
     */
    private void applyExtFields(BizStore store, StoreRequest request) {
        String group = normalizeUpper(request.getStoreGroup());
        if (group != null && !STORE_GROUPS.contains(group)) {
            throw new BusinessException(422, "非法的門店分組: " + request.getStoreGroup());
        }
        String currency = normalizeUpper(request.getCurrency());
        if (currency != null && !CURRENCIES.contains(currency)) {
            throw new BusinessException(422, "非法的門店貨幣: " + request.getCurrency());
        }
        BigDecimal longitude = request.getLongitude();
        if (longitude != null && (longitude.compareTo(LNG_MIN) < 0 || longitude.compareTo(LNG_MAX) > 0)) {
            throw new BusinessException(422, "經度需在 -180 ~ 180 之間");
        }
        BigDecimal latitude = request.getLatitude();
        if (latitude != null && (latitude.compareTo(LAT_MIN) < 0 || latitude.compareTo(LAT_MAX) > 0)) {
            throw new BusinessException(422, "緯度需在 -90 ~ 90 之間");
        }
        store.setStoreGroup(group);
        store.setCurrency(currency);
        store.setBossPhone(trimToNull(request.getBossPhone()));
        store.setLongitude(longitude);
        store.setLatitude(latitude);
        store.setHygieneNo(trimToNull(request.getHygieneNo()));
        store.setRegCertNo(trimToNull(request.getRegCertNo()));
        store.setTaxpayerNo(trimToNull(request.getTaxpayerNo()));
        // 入驻派生字段：状态白名单 + 已入驻时补操作人与时间（未入驻不写，避免造出“谁入驻了未入驻门店”的脏数据）
        Integer settleStatus = request.getSettleStatus();
        if (settleStatus != null && !SETTLE_STATUSES.contains(settleStatus)) {
            throw new BusinessException(422, "非法的入駐狀態: " + settleStatus);
        }
        store.setSettleContact(trimToNull(request.getSettleContact()));
        store.setSettleRemark(trimToNull(request.getSettleRemark()));
        // 门店状态与营业状态：不传保持原值（编辑表单未展示该字段时不得被重置回默认）
        Integer storeStatus = request.getStoreStatus();
        if (storeStatus != null && !STORE_STATUSES.contains(storeStatus)) {
            throw new BusinessException(422, "非法的門店狀態: " + storeStatus);
        }
        Integer businessStatus = request.getBusinessStatus();
        if (businessStatus != null && !BUSINESS_STATUSES.contains(businessStatus)) {
            throw new BusinessException(422, "非法的營業狀態: " + businessStatus);
        }
        store.setStoreStatus(storeStatus);
        store.setBusinessStatus(businessStatus);
        // 團購到店视图字段：商圈/分类/设施都是外键，必须存得回去才能显示
        Long customDistrictId = request.getCustomDistrictId();
        if (customDistrictId != null) {
            GroupbuyDistrict district = gbDistrictMapper.selectById(customDistrictId);
            if (district == null) {
                throw new BusinessException(422, "所選自定義商圈不存在");
            }
            if (district.getStatus() != null && district.getStatus() != 1) {
                throw new BusinessException(422, "所選自定義商圈已停用，請重新選擇");
            }
        }
        store.setCustomDistrictId(customDistrictId);
        Long groupbuyCategoryId = request.getGroupbuyCategoryId();
        if (groupbuyCategoryId != null) {
            GroupbuyStoreCategory category = gbCategoryMapper.selectById(groupbuyCategoryId);
            if (category == null) {
                throw new BusinessException(422, "所選門店分類不存在");
            }
            Long children = gbCategoryMapper.selectCount(new LambdaQueryWrapper<GroupbuyStoreCategory>()
                    .eq(GroupbuyStoreCategory::getParentId, groupbuyCategoryId));
            // 只允许挂叶子：挂到有子级的节点上，列表展示的路径就不是商户真正的分类
            if (children != null && children > 0) {
                throw new BusinessException(422, "只能選擇末級門店分類");
            }
        }
        store.setGroupbuyCategoryId(groupbuyCategoryId);
        store.setStoreLevel(request.getStoreLevel());
        store.setPackageExpireDays(request.getPackageExpireDays());
        List<Long> facilityIds = request.getFacilityIds();
        if (facilityIds != null && !facilityIds.isEmpty()) {
            List<Long> distinct = facilityIds.stream().filter(java.util.Objects::nonNull).distinct().toList();
            long found = gbFacilityMapper.selectCount(new LambdaQueryWrapper<GroupbuyFacility>()
                    .in(GroupbuyFacility::getId, distinct)).longValue();
            // 去重后数量与查到的数量都对不上，说明传了 null / 重复 / 不存在的 ID
            if (distinct.size() != facilityIds.size() || found != distinct.size()) {
                throw new BusinessException(422, "服務設施選項無效或重複");
            }
            store.setFacilityIds(distinct.stream().map(String::valueOf).collect(Collectors.joining(",")));
        }
        if (settleStatus != null) {
            store.setSettleStatus(settleStatus);
            // 操作人统一写「姓名(工号)」，与商家入驻跟进同一口径
            String signature = operatorResolver.operatorSignature(operatorResolver.currentUser());
            store.setSettleOperator(StringUtils.hasText(signature)
                    ? signature : operatorResolver.currentOperatorName());
            store.setSettleAt(LocalDateTime.now());
        }
    }

    /**
     * 回填业务视图列：最新合同 / 近7天客单价（業務商圈直接用已有的 region 字段，不在此处）。
     * <p>两项都是「一次分组查询」而不是逐行 count：门店列表每页 10~100 行，
     * N+1 在共享实例上会直接打爆连接配额。无数据时保持 null，前端显示为“-”，
     * 不把“没有订单”洗成 0 元客单价（那是两种不同的事实）。
     */
    private void fillBusinessViewFields(List<StoreVO> records) {
        if (records.isEmpty()) {
            return;
        }
        Set<Long> storeIds = records.stream().map(StoreVO::getId)
                .filter(java.util.Objects::nonNull).collect(java.util.stream.Collectors.toSet());
        if (storeIds.isEmpty()) {
            return;
        }
        // 1) 每店取最新一条合同（按 id 最大），并另判是否存在生效中合同推导入签约状态
        Map<Long, String> contractNos = new HashMap<>();
        Map<Long, String> contractPeriods = new HashMap<>();
        Set<Long> signedStoreIds = new HashSet<>();
        String placeholders = String.join(",", storeIds.stream().map(id -> "?").toList());
        jdbcTemplate.query("SELECT c.store_id, c.contract_no, c.period_start, c.period_end, c.status "
                        + "FROM biz_merchant_contract c "
                        + "JOIN (SELECT store_id, MAX(id) AS max_id FROM biz_merchant_contract "
                        + "      WHERE deleted = 0 AND store_id IN (" + placeholders + ") GROUP BY store_id) t "
                        + "  ON t.max_id = c.id",
                rs -> {
                    long storeId = rs.getLong("store_id");
                    contractNos.put(storeId, rs.getString("contract_no"));
                    java.sql.Date start = rs.getDate("period_start");
                    java.sql.Date end = rs.getDate("period_end");
                    if (start != null && end != null) {
                        contractPeriods.put(storeId, start.toLocalDate() + " ~ " + end.toLocalDate());
                    }
                    if (rs.getInt("status") == 1) {
                        signedStoreIds.add(storeId);
                    }
                },
                storeIds.toArray());
        // 2) 近7天完单金额均值（排除已取消：取消单没产生实际交易，算进去会拉低客单价）
        Map<Long, BigDecimal> avgTickets = new HashMap<>();
        List<Object> ticketArgs = new ArrayList<>();
        ticketArgs.add(LocalDateTime.now().minusDays(AVG_TICKET_DAYS - 1L).toLocalDate().atStartOfDay());
        ticketArgs.addAll(storeIds);
        jdbcTemplate.query("SELECT store_id, ROUND(AVG(amount), 2) AS avg_amount FROM biz_delivery_order "
                        + "WHERE deleted = 0 AND order_status <> 4 AND ordered_at >= ? AND store_id IN (" + placeholders + ") "
                        + "GROUP BY store_id",
                rs -> {
                    BigDecimal avg = rs.getBigDecimal("avg_amount");
                    if (avg != null) {
                        avgTickets.put(rs.getLong("store_id"), avg);
                    }
                },
                ticketArgs.toArray());
        for (StoreVO vo : records) {
            vo.setContractNo(contractNos.get(vo.getId()));
            vo.setContractPeriod(contractPeriods.get(vo.getId()));
            vo.setSignStatus(signedStoreIds.contains(vo.getId()) ? SIGN_STATUS_SIGNED : SIGN_STATUS_UNSIGNED);
            vo.setAvgTicket7d(avgTickets.get(vo.getId()));
        }
        fillGroupbuyViewFields(records);
    }

    /**
     * 回填團購到店视图的字典名称：自定義商圈 / 門店分類路径 / 服務設施。
     * <p>分类字典整张取回后在内存拼路径（最多几百行）：逐店向上回查父级会形成
     * 「门店数 x 层级」的 N+1，而分类表本身就在同一连接配额里。
     */
    private void fillGroupbuyViewFields(List<StoreVO> records) {
        Set<Long> districtIds = records.stream().map(StoreVO::getCustomDistrictId)
                .filter(java.util.Objects::nonNull).collect(java.util.stream.Collectors.toSet());
        if (!districtIds.isEmpty()) {
            Map<Long, String> names = new HashMap<>();
            gbDistrictMapper.selectBatchIds(districtIds).forEach(district ->
                    names.put(district.getId(), district.getNameZh()));
            records.stream().filter(vo -> vo.getCustomDistrictId() != null)
                    .forEach(vo -> vo.setCustomDistrictName(names.get(vo.getCustomDistrictId())));
        }
        Set<Long> categoryIds = records.stream().map(StoreVO::getGroupbuyCategoryId)
                .filter(java.util.Objects::nonNull).collect(java.util.stream.Collectors.toSet());
        if (!categoryIds.isEmpty()) {
            Map<Long, GroupbuyStoreCategory> index = gbCategoryMapper.selectList(null).stream()
                    .collect(Collectors.toMap(GroupbuyStoreCategory::getId, Function.identity(), (a, b) -> a));
            records.stream().filter(vo -> vo.getGroupbuyCategoryId() != null).forEach(vo -> {
                List<String> path = new ArrayList<>();
                Long cursor = vo.getGroupbuyCategoryId();
                // 防脏数据构成环时无限循环：层级封顶三级，多走一步即停
                for (int guard = 0; cursor != null && guard < 6; guard++) {
                    GroupbuyStoreCategory node = index.get(cursor);
                    if (node == null) {
                        break;
                    }
                    path.add(0, node.getNameZh());
                    cursor = node.getParentId();
                }
                vo.setGroupbuyCategoryName(path.isEmpty() ? null : String.join(" / ", path));
            });
        }
        boolean anyFacility = records.stream().anyMatch(vo -> vo.getFacilityIds() != null && !vo.getFacilityIds().isEmpty());
        if (anyFacility) {
            Map<Long, String> facilityNames = new HashMap<>();
            gbFacilityMapper.selectList(null).forEach(facility -> facilityNames.put(facility.getId(), facility.getNameZh()));
            for (StoreVO vo : records) {
                if (vo.getFacilityIds() == null || vo.getFacilityIds().isEmpty()) {
                    continue;
                }
                vo.setFacilityNames(vo.getFacilityIds().stream().map(facilityNames::get)
                        .filter(java.util.Objects::nonNull).toList());
            }
        }
    }

    /** 去空白后转大写；空串归一为 null（分组/币种为可空字段）。 */
    private static String normalizeUpper(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        return value.trim().toUpperCase();
    }

    /** 去空白；空串归一为 null。 */
    private static String trimToNull(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        return value.trim();
    }

    /** 业务频道解析：逗号分隔去重；空值返回空集合。 */
    private Set<String> parseBizChannels(String bizChannel) {
        if (!StringUtils.hasText(bizChannel)) {
            return Set.of();
        }
        return Arrays.stream(bizChannel.split(","))
                .map(String::trim)
                .filter(StringUtils::hasText)
                .collect(Collectors.toSet());
    }

    /** 业务频道校验：码值白名单 + 至少一个 + 美食外卖／超市百货互斥。返回去重后的码值集合。 */
    private Set<String> validateBizChannels(String bizChannel) {
        if (!StringUtils.hasText(bizChannel)) {
            throw new BusinessException(422, "業務頻道不能為空");
        }
        Set<String> codes = parseBizChannels(bizChannel);
        if (codes.isEmpty() || !BIZ_CHANNEL_CODES.containsAll(codes)) {
            throw new BusinessException(422, "非法的業務頻道: " + bizChannel);
        }
        if (codes.contains("1") && codes.contains("2")) {
            throw new BusinessException(422, "美食外賣與超市百貨互斥，不能同時配置");
        }
        return codes;
    }

    private String homeChannelOf(Set<String> codes) {
        return codes.contains("1") ? "1" : codes.contains("2") ? "2" : null;
    }

    /** 到家业务频道一经保存不可修改：界面锁定只是体验，这里才是边界。 */
    private void requireHomeChannelUnchanged(String before, Set<String> after) {
        String beforeHome = homeChannelOf(parseBizChannels(before));
        if (beforeHome == null) {
            return;
        }
        if (!beforeHome.equals(homeChannelOf(after))) {
            throw new BusinessException(422, "到家業務頻道一經保存不可修改");
        }
    }

    /** 主／辅营时段校验：仅美食外卖门店可配置；主营必填；辅营 1~2 个且不可与主营重复。 */
    private void validatePeriods(Set<String> channels, Integer mainPeriod, List<Integer> secondaryPeriods) {
        List<Integer> secondary = secondaryPeriods == null ? List.of() : secondaryPeriods;
        if (!channels.contains("1")) {
            if (mainPeriod != null || !secondary.isEmpty()) {
                throw new BusinessException(422, "僅美食外賣門店可配置主／輔營時段");
            }
            return;
        }
        if (mainPeriod == null || !PERIOD_CODES.contains(mainPeriod)) {
            throw new BusinessException(422, "請選擇合法的主營時段");
        }
        if (secondary.isEmpty() || secondary.size() > 2) {
            throw new BusinessException(422, "輔營時段須選擇 1~2 個");
        }
        if (new HashSet<>(secondary).size() != secondary.size() || !PERIOD_CODES.containsAll(secondary)) {
            throw new BusinessException(422, "輔營時段取值非法或重複");
        }
        if (secondary.contains(mainPeriod)) {
            throw new BusinessException(422, "主營時段不可與輔營時段重複");
        }
    }

    private String joinPeriods(List<Integer> periods) {
        if (periods == null || periods.isEmpty()) {
            return null;
        }
        return periods.stream().map(String::valueOf).collect(Collectors.joining(","));
    }

    /** 門店品類編碼規範化：空值允許（標籤文案不帶品類），非字典編碼直接拒絕，避免臟值落庫 */
    private String normalizeCategory(String category) {
        if (!StringUtils.hasText(category)) {
            return null;
        }
        StoreCategory matched = StoreCategory.of(category);
        if (matched == null) {
            throw new BusinessException("門店品類不合法");
        }
        return matched.getCode();
    }

    @Override
    public List<StoreBdVO> listBds(Long storeId) {
        requireStore(storeId);
        List<BizStoreBd> binds = bdMapper.selectList(new LambdaQueryWrapper<BizStoreBd>()
                .eq(BizStoreBd::getStoreId, storeId)
                .orderByAsc(BizStoreBd::getId));
        return toBdVos(binds, loadBdUserMap(binds));
    }

    @Override
    public StoreBdVO addBd(Long storeId, String bdEmpId) {
        requireStore(storeId);
        if (!StringUtils.hasText(bdEmpId)) {
            throw new BusinessException("請選擇BD員工");
        }
        SysUser bd = userMapper.selectOne(new LambdaQueryWrapper<SysUser>()
                .eq(SysUser::getEmpId, bdEmpId.trim()).last("LIMIT 1"));
        if (bd == null) {
            throw new BusinessException("BD員工不存在");
        }
        Long exists = bdMapper.selectCount(new LambdaQueryWrapper<BizStoreBd>()
                .eq(BizStoreBd::getStoreId, storeId)
                .eq(BizStoreBd::getBdEmpId, bd.getEmpId()));
        if (exists != null && exists > 0) {
            throw new BusinessException("該員工已綁定為門店BD");
        }
        BizStoreBd bind = new BizStoreBd();
        bind.setStoreId(storeId);
        bind.setBdEmpId(bd.getEmpId());
        bind.setBdName(bd.getName());
        bind.setCreatedBy(operatorResolver.currentOperatorName());
        bdMapper.insert(bind);
        touchStore(storeId);
        StoreBdVO vo = new StoreBdVO();
        vo.setId(bind.getId());
        vo.setBdEmpId(bd.getEmpId());
        vo.setBdName(bd.getName());
        vo.setDepartment(bd.getDepartment());
        vo.setPosition(bd.getPosition());
        vo.setJobLevel(bd.getJobLevel());
        return vo;
    }

    @Override
    public void removeBd(Long storeId, Long bindId) {
        BizStoreBd bind = bdMapper.selectById(bindId);
        if (bind == null || !bind.getStoreId().equals(storeId)) {
            throw new BusinessException("綁定記錄不存在");
        }
        bdMapper.deleteById(bindId);
        touchStore(storeId);
    }

    @Override
    public List<OptionVO> listByGroupCode(String groupCode, String brand) {
        if (!StringUtils.hasText(groupCode)) {
            return List.of();
        }
        BizMerchantGroup group = groupMapper.selectOne(new LambdaQueryWrapper<BizMerchantGroup>()
                .eq(BizMerchantGroup::getGroupCode, groupCode.trim()).last("LIMIT 1"));
        if (group == null) {
            return List.of();
        }
        LambdaQueryWrapper<BizStore> wrapper = new LambdaQueryWrapper<BizStore>()
                .eq(BizStore::getGroupId, group.getId());
        if (StringUtils.hasText(brand)) {
            wrapper.eq(BizStore::getBrand, brand.trim());
        }
        wrapper.orderByAsc(BizStore::getId);
        List<BizStore> stores = storeMapper.selectList(wrapper);
        return stores.stream()
                .map(s -> new OptionVO(s.getStoreCode(), s.getStoreName()))
                .toList();
    }

    @Override
    public List<OptionVO> listBdOptionsByGroupCode(String groupCode) {
        return listBdOptionsByGroupCode(groupCode, null);
    }

    /** 商家数据范围（S4）：storeIds 非 null 时只看这些门店的 BD 绑定；空集合返回空 */
    @Override
    public List<OptionVO> listBdOptionsByGroupCode(String groupCode, List<Long> storeIds) {
        if (!StringUtils.hasText(groupCode)) {
            return List.of();
        }
        if (storeIds != null && storeIds.isEmpty()) {
            return List.of();
        }
        BizMerchantGroup group = groupMapper.selectOne(new LambdaQueryWrapper<BizMerchantGroup>()
                .eq(BizMerchantGroup::getGroupCode, groupCode.trim()).last("LIMIT 1"));
        if (group == null) {
            return List.of();
        }
        List<BizStore> stores = storeMapper.selectList(new LambdaQueryWrapper<BizStore>()
                .eq(BizStore::getGroupId, group.getId())
                .in(storeIds != null, BizStore::getId, storeIds)
                .orderByAsc(BizStore::getId));
        if (stores.isEmpty()) {
            return List.of();
        }
        List<BizStoreBd> binds = bdMapper.selectList(new LambdaQueryWrapper<BizStoreBd>()
                .in(BizStoreBd::getStoreId, stores.stream().map(BizStore::getId).toList())
                .orderByAsc(BizStoreBd::getId));
        // 同一BD绑定多家门店时去重, 保持绑定顺序
        Map<String, String> bdMap = new LinkedHashMap<>();
        for (BizStoreBd b : binds) {
            bdMap.putIfAbsent(b.getBdEmpId(), b.getBdName());
        }
        return bdMap.entrySet().stream()
                .map(e -> new OptionVO(e.getKey(), e.getValue() + "(" + e.getKey() + ")"))
                .toList();
    }

    /** 为分页记录批量填充已绑定的BD列表 */
    private void attachBdList(List<StoreVO> records) {
        if (records.isEmpty()) {
            return;
        }
        List<BizStoreBd> binds = bdMapper.selectList(new LambdaQueryWrapper<BizStoreBd>()
                .in(BizStoreBd::getStoreId, records.stream().map(StoreVO::getId).toList())
                .orderByAsc(BizStoreBd::getId));
        Map<String, SysUser> userMap = loadBdUserMap(binds);
        Map<Long, List<BizStoreBd>> byStore = binds.stream()
                .collect(Collectors.groupingBy(BizStoreBd::getStoreId));
        for (StoreVO vo : records) {
            vo.setBdList(toBdVos(byStore.getOrDefault(vo.getId(), List.of()), userMap));
        }
    }

    /** 批量加载BD对应的员工信息（部门/职位/职级） */
    private Map<String, SysUser> loadBdUserMap(List<BizStoreBd> binds) {
        if (binds.isEmpty()) {
            return Map.of();
        }
        Set<String> empIds = binds.stream().map(BizStoreBd::getBdEmpId).collect(Collectors.toSet());
        return userMapper.selectList(new LambdaQueryWrapper<SysUser>()
                        .in(SysUser::getEmpId, empIds)).stream()
                .collect(Collectors.toMap(SysUser::getEmpId, Function.identity(), (a, b) -> a));
    }

    /** 绑定记录 -> 视图对象，员工信息取实时快照, 员工已删除时回退绑定时姓名 */
    private List<StoreBdVO> toBdVos(List<BizStoreBd> binds, Map<String, SysUser> userMap) {
        return binds.stream().map(b -> {
            StoreBdVO vo = new StoreBdVO();
            vo.setId(b.getId());
            vo.setBdEmpId(b.getBdEmpId());
            SysUser user = userMap.get(b.getBdEmpId());
            vo.setBdName(user != null ? user.getName() : b.getBdName());
            if (user != null) {
                vo.setDepartment(user.getDepartment());
                vo.setPosition(user.getPosition());
                vo.setJobLevel(user.getJobLevel());
            }
            return vo;
        }).toList();
    }

    /** BD绑定变更后刷新门店最后更新人/时间 */
    private void touchStore(Long storeId) {
        BizStore store = storeMapper.selectById(storeId);
        if (store != null) {
            store.setUpdatedBy(operatorResolver.currentOperatorName());
            storeMapper.updateById(store);
        }
    }

    @Override
    public void delete(Long id) {
        BizStore store = requireStore(id);
        // 合并逻辑删除 + 更新人记录为一次操作，避免 deleteById 丢失 updatedBy
        storeMapper.update(null, new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<BizStore>()
                .eq(BizStore::getId, id)
                .set(BizStore::getUpdatedBy, operatorResolver.currentOperatorName())
                .set(BizStore::getDeleted, 1));
    }

    /**
     * 生成下一个门店ID: 通过 BizSeqService 行锁保证并发不重号
     */
    private String generateStoreCode() {
        return bizSeqService.nextStoreCode();
    }

    private void requireGroupExists(Long groupId) {
        if (groupMapper.selectById(groupId) == null) {
            throw new BusinessException("所屬集團不存在");
        }
    }

    private BizStore requireStore(Long id) {
        BizStore store = storeMapper.selectById(id);
        if (store == null) {
            throw new BusinessException("門店不存在");
        }
        return store;
    }

    private Map<Long, BizMerchantGroup> getGroupMap() {
        List<BizMerchantGroup> groups = groupMapper.selectList(null);
        return groups.stream().collect(Collectors.toMap(BizMerchantGroup::getId, Function.identity()));
    }
}
