import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable } from "react-native";
import { router } from "expo-router";
import { StyleSheet } from "react-native-unistyles";
import { ScreenHeader } from "./screen-header";
import { ScreenTitle } from "./screen-title";
import { CompactHeader, WideHeaderBarGroups } from "./compact-header";
import { HeaderToggleButton } from "./header-toggle-button";
import { Icon } from "@/components/ui/icon";
import { ToolbarPill, useToolbarStyle } from "@/components/ui/toolbar-chrome";
import { useIsCompactFormFactor } from "@/constants/layout";
import type { ShortcutKey } from "@/utils/format-shortcut";
import type { VerticalBarGroupSpec } from "@/window-layout";

const NO_SHORTCUT: ShortcutKey[] = [];

interface BackHeaderProps {
  title?: string;
  rightContent?: ReactNode;
  barGroups?: readonly VerticalBarGroupSpec<ReactNode>[];
  verticalBarActive?: boolean;
  onBack?: () => void;
}

function goBack(): void {
  router.back();
}

export function BackHeader({
  title,
  rightContent,
  barGroups,
  verticalBarActive,
  onBack,
}: BackHeaderProps) {
  const isCompact = useIsCompactFormFactor();
  if (isCompact) {
    return (
      <CompactHeader
        navigation="back"
        title={title}
        onBack={onBack}
        actions={rightContent}
        barGroups={barGroups}
        verticalBarActive={verticalBarActive}
      />
    );
  }
  return (
    <DesktopBackHeader
      title={title}
      rightContent={rightContent}
      barGroups={barGroups}
      onBack={onBack}
    />
  );
}

/** The back button of a wide header, a pill on a touch screen. */
export function HeaderBackButton({ onPress, label }: { onPress?: () => void; label?: string }) {
  const { t } = useTranslation();
  const toolbarStyle = useToolbarStyle();
  const handlePress = onPress ?? goBack;
  const accessibilityLabel = label ?? t("common.actions.back");
  if (toolbarStyle === "pill") {
    return (
      <ToolbarPill floating={false} testID="header-back-pill">
        <HeaderToggleButton
          onPress={handlePress}
          tooltipLabel={accessibilityLabel}
          tooltipKeys={NO_SHORTCUT}
          tooltipSide="right"
          testID="header-back-button"
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
        >
          <Icon name="back" />
        </HeaderToggleButton>
      </ToolbarPill>
    );
  }
  return (
    <Pressable
      onPress={handlePress}
      style={styles.backButton}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID="header-back"
    >
      <Icon name="back" size="lg" />
    </Pressable>
  );
}

function DesktopBackHeader({ title, rightContent, barGroups, onBack }: BackHeaderProps) {
  const toolbarStyle = useToolbarStyle();
  const wideRight = useMemo(
    () =>
      rightContent || barGroups?.length ? (
        <WideHeaderBarGroups rightContent={rightContent} barGroups={barGroups} />
      ) : undefined,
    [barGroups, rightContent],
  );

  return (
    <ScreenHeader
      left={
        <>
          <HeaderBackButton onPress={onBack} />
          {title && <ScreenTitle>{title}</ScreenTitle>}
        </>
      }
      right={wideRight}
      leftStyle={toolbarStyle === "pill" ? undefined : styles.left}
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  left: {
    gap: theme.spacing[2],
  },
  backButton: {
    padding: theme.spacing[2],
    borderRadius: theme.borderRadius.lg,
  },
}));
