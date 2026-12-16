package com.mftb.admin.service;

import java.util.List;
import java.util.Set;

/**
 * 数据范围服务: 解析当前登录用户可见的商家集团编码集合
 * <p>
 * 权限来源: 功能角色授权(role) ∪ 部门授权(department),
 * 超管(sys_user.role=admin 或 functionRoles 绑定 sys_admin 角色) 返回 null 不限制;
 * 无授权返回空集合(严格模式).
 */
public interface DataScopeService {

    /**
     * 解析当前用户可见的 group_code 集合
     *
     * @return null = 超管不限制; 空 Set = 无授权看不到任何数据; 非空 = 可见的商家编码
     */
    Set<String> resolveAuthorizedGroupCodes();

    /**
     * 解析当前用户可见的门店 id 集合（店铺随心推：员工只能看到和操作被授权的门店）
     * <p>口径：商家会话 = 账号关联门店；平台员工 = 门店授权（角色 ∪ 部门），
     * 未配置门店授权时回退到已授权集团下的全部门店；超管不限制。
     *
     * @return null = 超管不限制; 空 List = 无任何门店; 非空 = 可见门店 id
     */
    List<Long> resolveAuthorizedStoreIds();

    /** 清空数据范围缓存 (数据授权变更后调用) */
    void evictAll();
}
