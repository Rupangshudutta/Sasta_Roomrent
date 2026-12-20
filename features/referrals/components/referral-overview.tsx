import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { getPlatformSettings } from "@/features/catalog/queries";
import { publicEnv } from "@/lib/config/public-env";
import { formatInr } from "@/lib/utils/format";

import { getMyReferralCode, getMyReferralTotals, getMyRewards } from "../queries";
import { referralLink } from "../schema";
import { ReferralTotalsGrid, RewardList } from "./earnings";
import { ReferralShareCard } from "./share-card";

/**
 * Code, link, totals and rewards: the same block for room seekers, owners and partners, since
 * everyone earns the same way (issue #42, decision 5).
 */
export async function ReferralOverview({ userId }: { userId: string }) {
  const [code, totals, rewards, settings] = await Promise.all([
    getMyReferralCode(userId),
    getMyReferralTotals(),
    getMyRewards(),
    getPlatformSettings(),
  ]);
  const reward = Number(settings.referral_reward_amount);
  const minPayout = Number(settings.referral_min_payout);

  return (
    <div className="space-y-6">
      <ReferralTotalsGrid totals={totals} minPayout={minPayout} />
      <Card>
        <CardHeader
          title="Refer a room owner"
          description="Share your code with owners. They enter it when they sign up on Sasta Room."
        />
        <CardBody>
          {code ? (
            <ReferralShareCard
              code={code}
              link={referralLink(publicEnv.NEXT_PUBLIC_SITE_URL, code)}
              rewardText={
                reward > 0
                  ? `You earn ${formatInr(reward)} for each owner who signs up with your code and gets their first listing approved. Our team checks every reward, and pays by UPI or bank transfer once your approved rewards reach ${formatInr(minPayout)}.`
                  : "Referral rewards are paused right now. Owners can still sign up with your code."
              }
            />
          ) : (
            <p className="text-muted text-sm">Your referral code is not available right now.</p>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Your rewards" />
        <CardBody>
          <RewardList rewards={rewards} />
        </CardBody>
      </Card>
    </div>
  );
}
