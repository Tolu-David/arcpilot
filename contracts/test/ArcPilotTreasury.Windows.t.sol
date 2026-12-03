// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {ArcPilotTreasury} from "../ArcPilotTreasury.sol";
import {MockERC20} from "../test-helpers/MockERC20.sol";

/// @notice Covers (1) idle-window handling for global + per-payee daily limits and
///         (2) payee remove / re-add preserving spend counters + activePayeeCount.
contract ArcPilotTreasuryWindowsTest is Test {
    ArcPilotTreasury internal t;
    MockERC20 internal usdc;

    address internal owner = makeAddr("owner");
    address internal pauser = makeAddr("pauser");
    address internal rescuer = makeAddr("rescuer");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    uint256 internal constant T0 = 1_700_000_000;
    uint256 internal constant L = 100e6;
    uint256 internal nonce;

    event PayeeSet(address indexed payee, string label, uint256 dailyLimit);

    function setUp() public {
        vm.warp(T0);
        usdc = new MockERC20("Mock USDC", "mUSDC", 6);
        t = new ArcPilotTreasury(owner, pauser, rescuer, address(usdc), 0, 0, L);
        usdc.mint(address(t), 1_000_000_000e6);
        vm.prank(owner);
        t.setPayee(alice, "alice", L);
    }

    // ───────────────────────── helpers ─────────────────────────

    function _configure(uint256 g, uint256 p) internal {
        vm.startPrank(owner);
        t.setGlobalDailyLimit(g);
        t.setPayee(alice, "alice", p);
        vm.stopPrank();
    }

    function _pay(address to, uint256 amt) internal {
        vm.prank(owner);
        t.pay(to, amt, bytes32(++nonce), "m");
    }

    /// Expect revert on the binding limit: global error if g != 0 (checked first), else payee error.
    function _payExpectLimit(address to, uint256 g, uint256 amt, uint256 remaining) internal {
        bytes32 id = bytes32(++nonce);
        if (g != 0) {
            vm.expectRevert(
                abi.encodeWithSelector(ArcPilotTreasury.ExceedsGlobalDailyLimit.selector, amt, remaining)
            );
        } else {
            vm.expectRevert(abi.encodeWithSelector(ArcPilotTreasury.ExceedsDailyLimit.selector, to, amt, remaining));
        }
        vm.prank(owner);
        t.pay(to, amt, id, "m");
    }

    function _spent(address p) internal view returns (uint256 s) {
        (, , s, , ) = t.payees(p);
    }

    function _start(address p) internal view returns (uint256 s) {
        (, , , s, ) = t.payees(p);
    }

    function _allowed(address p) internal view returns (bool a) {
        (, , , , a) = t.payees(p);
    }

    function _limit(address p) internal view returns (uint256 l) {
        (, l, , , ) = t.payees(p);
    }

    // ─────────────── (1) Idle window: parametrised scenario ───────────────

    /// g,p each either 0 (unlimited) or L; at least one is L.
    function _idleCheck(uint256 d, uint256 g, uint256 p) internal {
        _configure(g, p);
        skip(d * 1 days + 5 hours);
        uint256 start = T0 + d * 1 days;

        // one base unit over the limit reverts, nothing spent
        _payExpectLimit(alice, g, L + 1, L);

        // repeated pays summing to exactly the limit succeed
        _pay(alice, L / 2);
        _pay(alice, L / 2);
        assertEq(usdc.balanceOf(alice), L, "paid exactly limit");

        // one more base unit reverts with zero remaining
        _payExpectLimit(alice, g, 1, 0);
        assertEq(usdc.balanceOf(alice), L, "nothing extra paid");

        // windows are epoch aligned: advance by whole days only
        assertEq(t.globalDayStart(), start, "global dayStart aligned");
        assertEq(_start(alice), start, "payee dayStart aligned");
        assertEq(t.globalSpentToday(), L);
        assertEq(_spent(alice), L);

        // boundary: 1 second before dayStart + 1 day -> still same window
        vm.warp(start + 1 days - 1);
        _payExpectLimit(alice, g, 1, 0);
        assertEq(t.dailyRemainingPayee(alice), p == 0 ? type(uint256).max : 0);
        assertEq(t.dailyRemainingGlobal(), g == 0 ? type(uint256).max : 0);

        // boundary: exactly dayStart + 1 day -> resets
        vm.warp(start + 1 days);
        assertEq(t.dailyRemainingPayee(alice), p == 0 ? type(uint256).max : L);
        assertEq(t.dailyRemainingGlobal(), g == 0 ? type(uint256).max : L);
        _pay(alice, L);
        assertEq(t.globalDayStart(), start + 1 days, "next reset at next whole-day boundary");
        assertEq(_start(alice), start + 1 days);
        assertEq(t.globalSpentToday(), L);
        assertEq(_spent(alice), L);
        assertEq(usdc.balanceOf(alice), 2 * L);
        _payExpectLimit(alice, g, 1, 0);
    }

    function test_Idle_1Day_GlobalLimit() public { _idleCheck(1, L, 0); }
    function test_Idle_2Days_GlobalLimit() public { _idleCheck(2, L, 0); }
    function test_Idle_6Days_GlobalLimit() public { _idleCheck(6, L, 0); }
    function test_Idle_30Days_GlobalLimit() public { _idleCheck(30, L, 0); }

    function test_Idle_1Day_PayeeLimit() public { _idleCheck(1, 0, L); }
    function test_Idle_2Days_PayeeLimit() public { _idleCheck(2, 0, L); }
    function test_Idle_6Days_PayeeLimit() public { _idleCheck(6, 0, L); }
    function test_Idle_30Days_PayeeLimit() public { _idleCheck(30, 0, L); }

    function test_Idle_1Day_BothLimits() public { _idleCheck(1, L, L); }
    function test_Idle_2Days_BothLimits() public { _idleCheck(2, L, L); }
    function test_Idle_6Days_BothLimits() public { _idleCheck(6, L, L); }
    function test_Idle_30Days_BothLimits() public { _idleCheck(30, L, L); }

    /// Global is tighter than payee: global limit binds across multiple payees after idle.
    function test_Idle_GlobalLimitSharedAcrossPayeesAfterIdle() public {
        vm.startPrank(owner);
        t.setPayee(bob, "bob", L);
        vm.stopPrank();
        skip(6 days + 1 hours);
        _pay(alice, 60e6);
        _pay(bob, 40e6);
        assertEq(t.globalSpentToday(), L);
        _payExpectLimit(bob, L, 1, 0);
        _payExpectLimit(alice, L, 1, 0);
    }

    /// Payee added later has its own epoch (its creation time); idle advance is aligned to it.
    function test_Idle_PayeeWindowAlignedToOwnStart() public {
        skip(3 hours);
        uint256 bobStart = block.timestamp; // T0 + 3h
        vm.prank(owner);
        t.setPayee(bob, "bob", L);
        assertEq(_start(bob), bobStart);
        _configure(0, L); // global unlimited for isolation

        vm.warp(T0 + 6 days + 1 hours);
        _pay(bob, L);
        // elapsed since bobStart = 5d + 22h -> 5 whole days
        assertEq(_start(bob), bobStart + 5 days);
        _payExpectLimit(bob, 0, 1, 0);

        // next reset at bobStart + 6 days (= T0 + 6d + 3h)
        vm.warp(bobStart + 6 days - 1);
        _payExpectLimit(bob, 0, 1, 0);
        vm.warp(bobStart + 6 days);
        _pay(bob, L);
        assertEq(_start(bob), bobStart + 6 days);
        assertEq(usdc.balanceOf(bob), 2 * L);
    }

    // ─────────────── (1) Boundary without idle ───────────────

    function test_Boundary_OneSecondBeforeAndExactlyAtDayEnd() public {
        _pay(alice, L);
        vm.warp(T0 + 1 days - 1);
        _payExpectLimit(alice, L, 1, 0);
        assertEq(t.globalDayStart(), T0);
        assertEq(_start(alice), T0);
        vm.warp(T0 + 1 days);
        _pay(alice, L);
        assertEq(t.globalDayStart(), T0 + 1 days);
        assertEq(_start(alice), T0 + 1 days);
        assertEq(usdc.balanceOf(alice), 2 * L);
    }

    // ─────────────── (1) Known fixed-window property ───────────────

    function _straddle(uint256 g, uint256 p, uint256 idleDays) internal {
        _configure(g, p);
        if (idleDays != 0) skip(idleDays * 1 days);
        uint256 start = T0 + idleDays * 1 days;
        // first post-idle payment lands exactly at window start (so dayStart == start)
        // full-limit payment one second before the boundary of the window [start, start+1d)
        vm.warp(start + 1 days - 1);
        _pay(alice, L);
        _payExpectLimit(alice, g, 1, 0);
        // full-limit payment right at / after boundary succeeds
        vm.warp(start + 1 days);
        _pay(alice, L);
        assertEq(usdc.balanceOf(alice), 2 * L, "up to 2x limit straddling a boundary");
        _payExpectLimit(alice, g, 1, 0);
    }

    function test_KnownFixedWindowProperty_Allows2xLimitStraddlingBoundary_Both() public {
        _straddle(L, L, 0);
    }

    function test_KnownFixedWindowProperty_Allows2xLimitStraddlingBoundary_GlobalOnly() public {
        _straddle(L, 0, 0);
    }

    function test_KnownFixedWindowProperty_Allows2xLimitStraddlingBoundary_PayeeOnly() public {
        _straddle(0, L, 0);
    }

    function test_KnownFixedWindowProperty_Allows2xLimitStraddlingBoundary_AfterIdle() public {
        _straddle(L, L, 6);
    }

    // ─────────────── (1) Fuzz idle length ───────────────

    function testFuzz_IdleLength_TotalPaidInWindowNeverExceedsLimit(uint256 idle, uint256 first, uint8 mode) public {
        idle = bound(idle, 1, 400 days);
        first = bound(first, 1, L);
        uint256 m = mode % 3;
        uint256 g = m == 1 ? 0 : L;
        uint256 p = m == 0 ? 0 : L;
        _configure(g, p);

        skip(idle);
        uint256 start = T0 + (idle / 1 days) * 1 days;

        _pay(alice, first);
        _payExpectLimit(alice, g, L - first + 1, L - first);
        if (first < L) _pay(alice, L - first);
        _payExpectLimit(alice, g, 1, 0);

        assertEq(usdc.balanceOf(alice), L, "total paid in window == limit");
        assertEq(t.globalSpentToday(), L);
        assertEq(_spent(alice), L);
        assertEq(t.globalDayStart(), start, "aligned");
        assertEq(_start(alice), start, "aligned");
        assertLe(block.timestamp, start + 1 days - 1);

        // next reset exactly at the next whole-day boundary
        vm.warp(start + 1 days - 1);
        _payExpectLimit(alice, g, 1, 0);
        vm.warp(start + 1 days);
        _pay(alice, L);
        assertEq(t.globalDayStart(), start + 1 days);
        assertEq(usdc.balanceOf(alice), 2 * L);
    }

    // ─────────────── (2) Payee re-add ───────────────

    function test_ReAdd_PreservesSpentTodayAndDayStart() public {
        _pay(alice, 40e6);
        uint256 startBefore = _start(alice);

        vm.startPrank(owner);
        t.removePayee(alice);
        vm.stopPrank();
        skip(2 hours);
        vm.prank(owner);
        t.setPayee(alice, "alice2", L);

        assertTrue(_allowed(alice));
        assertEq(_spent(alice), 40e6, "spentToday preserved");
        assertEq(_start(alice), startBefore, "dayStart preserved");
        assertEq(t.dailyRemainingPayee(alice), 60e6);
    }

    function test_ReAdd_LimitCannotBeReusedEarly() public {
        _configure(0, L);
        _pay(alice, 40e6);
        vm.prank(owner);
        t.removePayee(alice);
        vm.prank(owner);
        t.setPayee(alice, "alice", L);

        _payExpectLimit(alice, 0, 60e6 + 1, 60e6);
        _pay(alice, 60e6);
        _payExpectLimit(alice, 0, 1, 0);
        assertEq(usdc.balanceOf(alice), L);
    }

    function test_ReAdd_FullySpentThenReAddedStillExhausted() public {
        _configure(0, L);
        _pay(alice, L);
        vm.prank(owner);
        t.removePayee(alice);
        vm.prank(owner);
        t.setPayee(alice, "alice", L);
        _payExpectLimit(alice, 0, 1, 0);
    }

    function test_ReAdd_WithNewLimitUsesPreservedSpend() public {
        _configure(0, L);
        _pay(alice, 40e6);
        vm.prank(owner);
        t.removePayee(alice);
        vm.prank(owner);
        t.setPayee(alice, "alice", 150e6);
        assertEq(_limit(alice), 150e6);
        assertEq(_spent(alice), 40e6);
        _payExpectLimit(alice, 0, 110e6 + 1, 110e6);
        _pay(alice, 110e6);
    }

    function test_ReAdd_PayWhileRemovedReverts() public {
        vm.prank(owner);
        t.removePayee(alice);
        vm.expectRevert(abi.encodeWithSelector(ArcPilotTreasury.NotAllowedPayee.selector, alice));
        vm.prank(owner);
        t.pay(alice, 1, bytes32(uint256(999)), "m");
    }

    function test_ReAdd_WindowResetsNormallyAfterFullDay() public {
        _configure(0, L);
        _pay(alice, L);
        vm.prank(owner);
        t.removePayee(alice);
        vm.prank(owner);
        t.setPayee(alice, "alice", L);

        vm.warp(T0 + 1 days - 1);
        _payExpectLimit(alice, 0, 1, 0);
        vm.warp(T0 + 1 days);
        assertEq(t.dailyRemainingPayee(alice), L);
        _pay(alice, L);
        assertEq(_spent(alice), L);
        assertEq(_start(alice), T0 + 1 days);
        assertEq(usdc.balanceOf(alice), 2 * L);
    }

    function test_ReAdd_AfterIdleDaysWhileRemovedResetsAlignedToOriginalStart() public {
        _configure(0, L);
        _pay(alice, L);
        vm.prank(owner);
        t.removePayee(alice);
        skip(5 days + 7 hours);
        vm.prank(owner);
        t.setPayee(alice, "alice", L);
        // still stale-preserved until next pay
        assertEq(_spent(alice), L);
        assertEq(_start(alice), T0);
        assertEq(t.dailyRemainingPayee(alice), L);
        _pay(alice, L);
        assertEq(_start(alice), T0 + 5 days);
        assertEq(_spent(alice), L);
        _payExpectLimit(alice, 0, 1, 0);
    }

    function test_ReAdd_EmitsPayeeSet() public {
        vm.prank(owner);
        t.removePayee(alice);
        vm.expectEmit(true, false, false, true, address(t));
        emit PayeeSet(alice, "again", 5e6);
        vm.prank(owner);
        t.setPayee(alice, "again", 5e6);
    }

    function test_UpdateActivePayee_DoesNotResetCounters() public {
        _configure(0, L);
        _pay(alice, 30e6);
        skip(3 hours);
        vm.prank(owner);
        t.setPayee(alice, "renamed", 200e6);
        assertEq(_spent(alice), 30e6);
        assertEq(_start(alice), T0);
        assertEq(_limit(alice), 200e6);
    }

    // ─────────────── (2) activePayeeCount ───────────────

    function test_ActivePayeeCount_AddRemoveReAddLabelUpdate() public {
        // setUp added alice
        assertEq(t.activePayeeCount(), 1);
        assertEq(t.payeeCount(), 1);

        vm.startPrank(owner);
        t.setPayee(bob, "bob", L);
        assertEq(t.activePayeeCount(), 2, "add");

        t.removePayee(alice);
        assertEq(t.activePayeeCount(), 1, "remove");

        t.setPayee(alice, "alice", L);
        assertEq(t.activePayeeCount(), 2, "re-add");

        t.setPayee(alice, "alice-renamed", L);
        assertEq(t.activePayeeCount(), 2, "label-only update of active payee");

        t.setPayee(alice, "alice-renamed", 5e6);
        assertEq(t.activePayeeCount(), 2, "limit update of active payee");

        t.removePayee(bob);
        t.removePayee(alice);
        assertEq(t.activePayeeCount(), 0, "all removed");
        assertEq(t.payeeCount(), 0);

        t.setPayee(bob, "bob", L);
        assertEq(t.activePayeeCount(), 1, "re-add after zero");

        // removing an already-removed payee reverts and leaves count intact
        vm.expectRevert(abi.encodeWithSelector(ArcPilotTreasury.NotAllowedPayee.selector, alice));
        t.removePayee(alice);
        assertEq(t.activePayeeCount(), 1);

        // repeated re-add / remove cycles don't drift
        for (uint256 i; i < 5; i++) {
            t.setPayee(alice, "alice", L);
            t.removePayee(alice);
        }
        assertEq(t.activePayeeCount(), 1);
        t.setPayee(alice, "alice", L);
        assertEq(t.activePayeeCount(), 2);
        vm.stopPrank();
    }

    function test_ActivePayeeCount_RemoveUnknownReverts() public {
        vm.expectRevert(abi.encodeWithSelector(ArcPilotTreasury.NotAllowedPayee.selector, carol));
        vm.prank(owner);
        t.removePayee(carol);
        assertEq(t.activePayeeCount(), 1);
    }

    // ─────────────── (2) brand-new payee init ───────────────

    function test_NewPayee_InitialisedFreshAtCurrentTimestamp() public {
        _pay(alice, 10e6);
        skip(5 days + 123);
        vm.prank(owner);
        t.setPayee(carol, "carol", 50e6);
        assertEq(_spent(carol), 0);
        assertEq(_start(carol), block.timestamp);
        assertTrue(_allowed(carol));
        assertEq(_limit(carol), 50e6);
        // existing payee unaffected
        assertEq(_spent(alice), 10e6);
        assertEq(_start(alice), T0);
    }

    function test_NewPayee_AddedAfterOthersSpent_StartsWithZeroSpent() public {
        _configure(0, L);
        _pay(alice, L);
        skip(1 hours);
        vm.prank(owner);
        t.setPayee(bob, "bob", L);
        assertEq(_spent(bob), 0);
        assertEq(_start(bob), T0 + 1 hours);
        _pay(bob, L);
        _payExpectLimit(bob, 0, 1, 0);
    }

    function test_ReAddedPayee_NotReinitialisedToNow() public {
        skip(10 hours);
        vm.prank(owner);
        t.removePayee(alice);
        skip(20 hours);
        vm.prank(owner);
        t.setPayee(alice, "alice", L);
        assertEq(_start(alice), T0, "dayStart not reset to block.timestamp");
        assertEq(_spent(alice), 0);
    }

    function test_SetPayee_ZeroAddressReverts() public {
        vm.expectRevert(ArcPilotTreasury.ZeroAddress.selector);
        vm.prank(owner);
        t.setPayee(address(0), "x", 1);
    }
}
