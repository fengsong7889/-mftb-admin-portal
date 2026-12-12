package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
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
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreBdMapper;
import com.mftb.admin.mapper.BizStoreMapper;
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
import java.util.ArrayList;
import java.util.Arrays;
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

    private static final BigDecimal LNG_MIN = new BigDecimal("-180");
    private static final BigDecimal LNG_MAX = new BigDecimal("180");
    private static final BigDecimal LAT_MIN = new BigDecimal("-90");
    private static final BigDecimal LAT_MAX = new BigDecimal("90");

    private final BizStoreMapper storeMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final BizStoreBdMapper bdMapper;
    private final SysUserMapper userMapper;
    private final OperatorResolver operatorResolver;
    private final JdbcTemplate jdbcTemplate;
    private final BizSeqService bizSeqService;

    @Override
    public PageResult<StoreVO> list(StoreQuery query) {
        Map<Long, BizMerchantGroup> groupMap = getGroupMap();

        LambdaQueryWrapper<BizStore> wrapper = new LambdaQueryWrapper<>();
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
    public List<StoreVO> listByGroupId(Long groupId) {
        LambdaQueryWrapper<BizStore> wrapper = new LambdaQueryWrapper<>();
        if (groupId != null) {
            wrapper.eq(BizStore::getGroupId, groupId);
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
        Set<String> channels = validateBizChannels(request.getBizChannel());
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
        Set<String> channels = validateBizChannels(request.getBizChannel());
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
        if (!StringUtils.hasText(groupCode)) {
            return List.of();
        }
        BizMerchantGroup group = groupMapper.selectOne(new LambdaQueryWrapper<BizMerchantGroup>()
                .eq(BizMerchantGroup::getGroupCode, groupCode.trim()).last("LIMIT 1"));
        if (group == null) {
            return List.of();
        }
        List<BizStore> stores = storeMapper.selectList(new LambdaQueryWrapper<BizStore>()
                .eq(BizStore::getGroupId, group.getId())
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
