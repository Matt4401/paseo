import type { ReactNode } from "react";
import { StyleSheet } from "react-native-unistyles";
import { HeaderBackButton } from "./back-header";
import { ScreenHeader } from "./screen-header";
import { ScreenTitle } from "./screen-title";
import { CompactHeader } from "./compact-header";
import { SidebarMenuToggle } from "./sidebar-menu-toggle";
import { useIsCompactFormFactor } from "@/constants/layout";

interface MenuHeaderProps {
  title?: string;
  /** Adds a back button. On compact it takes the place of the menu. */
  onBack?: () => void;
  backLabel?: string;
  rightContent?: ReactNode;
  borderless?: boolean;
  testID?: string;
}

export function MenuHeader({
  title,
  onBack,
  backLabel,
  rightContent,
  borderless,
  testID,
}: MenuHeaderProps) {
  const isCompact = useIsCompactFormFactor();
  if (isCompact) {
    return (
      <CompactHeader
        navigation={onBack ? "back" : "menu"}
        onBack={onBack}
        title={title}
        actions={rightContent}
        testID={testID}
      />
    );
  }
  return (
    <ScreenHeader
      left={
        <>
          <SidebarMenuToggle />
          {onBack ? <HeaderBackButton onPress={onBack} label={backLabel} /> : null}
          {title && <ScreenTitle>{title}</ScreenTitle>}
        </>
      }
      right={rightContent}
      leftStyle={styles.left}
      borderless={borderless}
      testID={testID}
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  left: {
    gap: theme.spacing[2],
  },
}));
