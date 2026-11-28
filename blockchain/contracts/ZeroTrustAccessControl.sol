// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract ZeroTrustAccessControl {
    address public immutable authority;
    uint256 public totalAuditLogs;

    // deviceId => (userWalletAddress => isAllowed)
    mapping(string => mapping(address => bool)) private permissions;

    event AccessGranted(string deviceId, address indexed user, uint256 timestamp);
    event AccessRevoked(string deviceId, address indexed user, uint256 timestamp);
    event AccessAuditLogged(
        uint256 indexed logId,
        string deviceId,
        address indexed actor,
        bool allowed,
        string reason,
        uint256 timestamp
    );

    modifier onlyAuthority() {
        require(msg.sender == authority, "Only security authority allowed");
        _;
    }

    constructor() {
        authority = msg.sender;
    }

    function grantAccess(string calldata deviceId, address user) external onlyAuthority {
        require(user != address(0), "Invalid wallet address");
        permissions[deviceId][user] = true;
        emit AccessGranted(deviceId, user, block.timestamp);
    }

    function revokeAccess(string calldata deviceId, address user) external onlyAuthority {
        permissions[deviceId][user] = false;
        emit AccessRevoked(deviceId, user, block.timestamp);
    }

    // Fast read-only check used by the NestJS gateway (< few ms)
    function isAuthorized(string calldata deviceId, address user) external view returns (bool) {
        return permissions[deviceId][user];
    }

    // Immutable security audit log recorded asynchronously
    function logAccessAttempt(
        string calldata deviceId,
        address actor,
        bool allowed,
        string calldata reason
    ) external onlyAuthority {
        totalAuditLogs += 1;
        emit AccessAuditLogged(
            totalAuditLogs,
            deviceId,
            actor,
            allowed,
            reason,
            block.timestamp
        );
    }
}
