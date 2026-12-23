/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.entity.GroupbuyProduct;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

/** 团购商品目录 Mapper（商品推广售卖资格与归属校验真源） */
@Mapper
public interface GroupbuyProductMapper extends BaseMapper<GroupbuyProduct> {

    /** 权重榜以授权核销门店限制商品及总数，而不是取全库后再裁剪。 */
    @Select("""
            <script>
            SELECT p.id, p.product_code, p.product_name, p.category_name, p.enabled, p.updated_at
            FROM biz_groupbuy_product p
            WHERE p.deleted = 0 AND p.channel = 'groupBuy'
              AND EXISTS (
                SELECT 1 FROM biz_groupbuy_product_store b
                JOIN biz_store s ON s.id = b.store_id AND s.deleted = 0
                WHERE b.product_id = p.id AND FIND_IN_SET(#{brand}, s.brand) > 0
                  AND FIND_IN_SET('3', s.biz_channel) > 0
                  <if test="storeIds != null">
                    <choose>
                      <when test="storeIds.size() > 0">
                        AND s.id IN <foreach collection="storeIds" item="id" open="(" separator="," close=")">#{id}</foreach>
                      </when>
                      <otherwise>AND 1 = 0</otherwise>
                    </choose>
                  </if>
              )
            ORDER BY p.id
            </script>
            """)
    Page<GroupbuyProduct> selectScorePage(Page<GroupbuyProduct> page, @Param("brand") String brand,
                                          @Param("storeIds") List<Long> storeIds);
}
