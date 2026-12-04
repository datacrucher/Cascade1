// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IProjectRegistry} from "./interfaces/IProjectRegistry.sol";

/// @title ProjectRegistry
/// @notice Open-source projects (name, repo URL), their maintainer sets + approval threshold,
///         and dependency edges (downstream depends on upstream) used to draw the ecosystem graph.
contract ProjectRegistry is IProjectRegistry {
    uint256 public constant MAX_MAINTAINERS = 20;

    struct Project {
        string name;
        string repoUrl;
        address[] maintainers;
        uint8 threshold;
        uint256[] dependencies; // upstream project ids
    }

    uint256 private _count;
    mapping(uint256 => Project) private _projects;
    mapping(uint256 => mapping(address => bool)) private _isMaintainer;
    mapping(bytes32 => uint256) private _byRepo;
    /// @notice hasDependency[downstream][upstream]
    mapping(uint256 => mapping(uint256 => bool)) public hasDependency;

    event ProjectRegistered(
        uint256 indexed projectId, string name, string repoUrl, address[] maintainers, uint8 threshold
    );
    event DependencyAdded(uint256 indexed downstream, uint256 indexed upstream);

    error EmptyField();
    error InvalidMaintainers();
    error InvalidThreshold();
    error DuplicateRepo(uint256 existingProjectId);
    error UnknownProject(uint256 projectId);
    error NotMaintainer();
    error InvalidDependency();

    /// @notice Register a project. Anyone may register; ids start at 1.
    /// @param name Display name, e.g. "Library A".
    /// @param repoUrl Canonical GitHub URL, e.g. "https://github.com/org/library-a". Must be unique.
    /// @param maintainers Distinct, non-zero maintainer addresses (1..MAX_MAINTAINERS).
    /// @param threshold_ Minimum approvals any claim on this project's commitments must collect (1..maintainers).
    /// @return projectId The new project's id.
    function registerProject(
        string calldata name,
        string calldata repoUrl,
        address[] calldata maintainers,
        uint8 threshold_
    ) external returns (uint256 projectId) {
        if (bytes(name).length == 0 || bytes(repoUrl).length == 0) revert EmptyField();
        if (maintainers.length == 0 || maintainers.length > MAX_MAINTAINERS) revert InvalidMaintainers();
        if (threshold_ == 0 || threshold_ > maintainers.length) revert InvalidThreshold();
        bytes32 repoHash = keccak256(bytes(repoUrl));
        if (_byRepo[repoHash] != 0) revert DuplicateRepo(_byRepo[repoHash]);

        projectId = ++_count;
        Project storage p = _projects[projectId];
        p.name = name;
        p.repoUrl = repoUrl;
        p.threshold = threshold_;
        for (uint256 i; i < maintainers.length; ++i) {
            address m = maintainers[i];
            if (m == address(0) || _isMaintainer[projectId][m]) revert InvalidMaintainers();
            _isMaintainer[projectId][m] = true;
            p.maintainers.push(m);
        }
        _byRepo[repoHash] = projectId;

        emit ProjectRegistered(projectId, name, repoUrl, maintainers, threshold_);
    }

    /// @notice Declare that `downstream` depends on `upstream`. Caller must maintain `downstream`.
    function addDependency(uint256 downstream, uint256 upstream) external {
        _requireExists(downstream);
        _requireExists(upstream);
        if (downstream == upstream || hasDependency[downstream][upstream]) revert InvalidDependency();
        if (!_isMaintainer[downstream][msg.sender]) revert NotMaintainer();

        hasDependency[downstream][upstream] = true;
        _projects[downstream].dependencies.push(upstream);
        emit DependencyAdded(downstream, upstream);
    }

    /// @notice Whether `who` maintains `projectId` (false for unknown projects).
    function isMaintainer(uint256 projectId, address who) external view returns (bool) {
        return _isMaintainer[projectId][who];
    }

    /// @notice The project's approval threshold (0 for unknown projects).
    function threshold(uint256 projectId) external view returns (uint8) {
        return _projects[projectId].threshold;
    }

    /// @notice Number of maintainers of `projectId`.
    function maintainerCount(uint256 projectId) external view returns (uint256) {
        return _projects[projectId].maintainers.length;
    }

    /// @notice Number of registered projects; valid ids are 1..projectCount().
    function projectCount() external view returns (uint256) {
        return _count;
    }

    /// @notice Full project record.
    function getProject(uint256 projectId)
        external
        view
        returns (string memory name, string memory repoUrl, address[] memory maintainers, uint8 threshold_)
    {
        _requireExists(projectId);
        Project storage p = _projects[projectId];
        return (p.name, p.repoUrl, p.maintainers, p.threshold);
    }

    /// @notice Upstream project ids that `projectId` depends on (graph edges upstream → projectId).
    function getDependencies(uint256 projectId) external view returns (uint256[] memory) {
        _requireExists(projectId);
        return _projects[projectId].dependencies;
    }

    /// @notice Project id for an exact repo URL, or 0 if none.
    function projectIdByRepo(string calldata repoUrl) external view returns (uint256) {
        return _byRepo[keccak256(bytes(repoUrl))];
    }

    function _requireExists(uint256 projectId) private view {
        if (projectId == 0 || projectId > _count) revert UnknownProject(projectId);
    }
}
