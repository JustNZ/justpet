/**
 * What a screen shows before it has anything: skeletons in the shape of the
 * content about to arrive (so nothing jumps when it does), and empty states
 * that say what is going on in a friendly line, under the logo's cat.
 */
import { Card, Skeleton, Text } from 'panelui-native';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useCSSVariable } from 'uniwind';

/** The mark's single-line cat head (assets/brand/logo-mono.svg), in any colour. */
export function CatLine({ size = 64, color }: { size?: number; color?: string }) {
  const muted = useCSSVariable('--color-muted-foreground') as string | undefined;
  const c = color ?? muted;
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Path
        fill="none"
        stroke={c}
        strokeWidth={22}
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M54 124 L54 46 L112 80 Q128 76 144 80 L202 46 L202 124 A74 74 0 0 1 54 124 Z"
      />
      <Circle cx={128} cy={140} r={14} fill={c} />
    </Svg>
  );
}

export function EmptyNote({ title, body }: { title: string; body?: string }) {
  return (
    <Card className="items-center gap-3 px-6 py-8">
      <CatLine size={56} />
      <Text weight="semibold" className="text-center">
        {title}
      </Text>
      {body ? (
        <Text size="sm" muted className="text-center">
          {body}
        </Text>
      ) : null}
    </Card>
  );
}

/** Home while HA's registries load: the Today card's rows and two rows of tiles. */
export function HomeSkeleton() {
  return (
    <View className="gap-4">
      <Card className="gap-1 p-2">
        {[0, 1, 2].map((i) => (
          <View key={i} className="flex-row items-center gap-3 px-2 py-2">
            <Skeleton className="h-11 w-11 rounded-full" />
            <Skeleton className="h-4 flex-1 rounded-md" />
            <Skeleton className="h-11 w-11 rounded-full" />
            <Skeleton className="h-11 w-11 rounded-full" />
          </View>
        ))}
      </Card>
      {[0, 1].map((r) => (
        <View key={r} className="flex-row gap-3">
          {[0, 1].map((c) => (
            <Card key={c} className="flex-1 items-center gap-2 p-3">
              <Skeleton className="h-24 w-24 rounded-2xl" />
              <Skeleton className="h-4 w-24 rounded-md" />
              <Skeleton className="h-3 w-28 rounded-md" />
              <Skeleton className="mt-2 h-8 w-full rounded-full" />
            </Card>
          ))}
        </View>
      ))}
    </View>
  );
}

/** The timeline while a day loads: times on the rail, cards beside them. */
export function TimelineSkeleton() {
  return (
    <View>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} className="flex-row gap-3">
          <View className="w-12 items-center pt-4">
            <Skeleton className="h-3 w-9 rounded-md" />
          </View>
          <Card className="mb-3 flex-1 flex-row gap-3 p-3">
            <View className="flex-1 gap-2">
              <View className="flex-row items-center gap-2">
                <Skeleton className="h-7 w-7 rounded-full" />
                <Skeleton className="h-4 flex-1 rounded-md" />
              </View>
              <Skeleton className="h-3 w-3/4 rounded-md" />
            </View>
            {i % 2 === 0 ? <Skeleton className="h-20 w-24 rounded-xl" /> : null}
          </Card>
        </View>
      ))}
    </View>
  );
}
