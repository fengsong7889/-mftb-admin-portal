package com.mftb.admin.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.mftb.admin.entity.AdAlgorithm;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.Collection;
import java.util.List;

/** 推广算法登记实体（共享核心层，对应「算法库」菜单） Mapper */
@Mapper
public interface AdAlgorithmMapper extends BaseMapper<AdAlgorithm> {

    /**
     * 按主键读取算法，包含已逻辑删除的记录。
     * <p>销售定价启用后，算法停用/删除都不影响继续售卖（2026-12-03 定版）；
     * 购买链路仍需要算法快照（品牌/协议/编号），所以删除行也要读得到，
     * 不能只靠 @TableLogic 视图把"已删除"误报成"不存在"。
     * <p>id 走 #{} 绑定参数，不拼接用户输入。
     */
    @Select("SELECT * FROM biz_ad_algorithm WHERE id = #{id}")
    AdAlgorithm selectByIdIncludeDeleted(@Param("id") Long id);

    /** 批量版本：同上，包含已逻辑删除的记录，用于频道/候选集回查绑定是否失配 */
    @Select("<script>SELECT * FROM biz_ad_algorithm WHERE id IN "
            + "<foreach collection='ids' item='id' open='(' separator=',' close=')'>#{id}</foreach></script>")
    List<AdAlgorithm> selectByIdsIncludeDeleted(@Param("ids") Collection<Long> ids);
}
