package com.mftb.admin.service;

import com.mftb.admin.dto.OptionVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.dto.StoreBdVO;
import com.mftb.admin.dto.StoreQuery;
import com.mftb.admin.dto.StoreRequest;
import com.mftb.admin.dto.StoreVO;

import java.util.List;

/**
 * 门店服务
 */
public interface StoreService {

    /** 分页查询门店 */
    PageResult<StoreVO> list(StoreQuery query);

    /**
     * 按集团查询门店（下拉选项用）
     * <p>storeIds 为当前会话的数据范围：null=不限制（超管），空集合=无任何可见门店。
     * 本接口没有「不传范围」的形态——门店下拉一旦被放宽给业务菜单，就必须按数据授权收敛，
     * 否则等于把全量门店清单发给任何命中业务菜单的账号。
     */
    List<StoreVO> listByGroupId(Long groupId, List<Long> storeIds);

    /** 门店ID/名称搜索下拉选项（选项值为门店ID） */
    List<OptionVO> searchOptions(String keyword);

    /** 门店最后更新人搜索下拉选项 */
    List<OptionVO> searchUpdatedByOptions(String keyword);

    /** 新增门店 */
    StoreVO create(StoreRequest request);

    /** 编辑门店 */
    StoreVO update(Long id, StoreRequest request);

    /** 查询门店已绑定的BD列表（含部门/职位/职级） */
    List<StoreBdVO> listBds(Long storeId);

    /** 新增绑定BD */
    StoreBdVO addBd(Long storeId, String bdEmpId);

    /** 解除绑定BD */
    void removeBd(Long storeId, Long bindId);

    /** 按集团编码+品牌查询门店下拉选项（充值扣款门店用） */
    List<OptionVO> listByGroupCode(String groupCode, String brand);

    /** 按集团ID（group_code）查询集团下门店已绑定的BD选项 */
    List<OptionVO> listBdOptionsByGroupCode(String groupCode);

    /** 商家数据范围（S4）：storeIds 非 null 时只看这些门店的 BD 绑定 */
    List<OptionVO> listBdOptionsByGroupCode(String groupCode, java.util.List<Long> storeIds);

    /** 删除门店 */
    void delete(Long id);
}
