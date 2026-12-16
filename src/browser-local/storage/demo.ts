import { localCivilDate } from "../../lib/application-calendar";
import { snoozeDate } from "../ui/quick-actions";
import { assertUniqueUrl, LocalDataChangedError, nextTimestamp, type DeletedApplication } from "./index";
import { applicationWithInput, makeApplication, type LocalApplication, type LocalApplicationInput } from "./schema";

function sampleApplications(today: string): LocalApplication[] {
  const day = (offset: number) => snoozeDate(today, offset);
  const roles: LocalApplicationInput[] = [
    {
      company: "Juniper Harbor", jobTitle: "Product Designer", status: "Applied", appliedDate: day(-2),
      location: "Boston, MA", jobType: "Hybrid", salary: "$115,000–$135,000",
      nextStep: "Send portfolio walkthrough", nextStepDate: today,
      notes: "Lead with the checkout redesign and include the usability test results.",
      description: "Partner with research and engineering to simplify checkout for independent shops.",
    },
    {
      company: "Pollen Works", jobTitle: "UX Designer", status: "Interview", appliedDate: day(-5),
      location: "New York, NY", jobType: "Remote", salary: "$120,000–$140,000",
      nextStep: "Meet the design lead", nextStepDate: day(1),
      notes: "Ask how the team validates prototypes with customers.",
    },
    {
      company: "Brightloom Maps", jobTitle: "Interaction Designer", status: "Applied", appliedDate: day(-8),
      location: "Chicago, IL", jobType: "Remote", nextStep: "Follow up with recruiter", nextStepDate: day(-1),
    },
    {
      company: "Tern & Grove", jobTitle: "Senior Product Designer", status: "Interview", appliedDate: day(-12),
      location: "Cambridge, MA", jobType: "Onsite", nextStep: "Present case study", nextStepDate: day(3),
      notes: "Plan for a 20-minute presentation and 10 minutes of questions.",
    },
    {
      company: "Copper Finch", jobTitle: "Design Systems Designer", status: "Offer", appliedDate: day(-21),
      location: "Boston, MA", jobType: "Hybrid", salary: "$132,000",
      nextStep: "Review offer details", nextStepDate: day(2),
    },
    {
      company: "Willow Arcade", jobTitle: "UX Researcher", status: "Rejected", appliedDate: day(-25),
      location: "Providence, RI", jobType: "Hybrid", notes: "Team needed more experience with field studies.",
    },
    {
      company: "Northwind Orchard", jobTitle: "Product Designer", status: "Saved",
      location: "Portland, ME", jobType: "Remote", nextStep: "Tailor résumé", nextStepDate: day(4),
    },
    {
      company: "Fable Ferry", jobTitle: "Mobile UX Designer", status: "Saved",
      location: "Boston, MA", jobType: "Hybrid", notes: "Check whether the role covers both iOS and Android.",
    },
  ];
  return roles.map(makeApplication);
}

// Only application operations are available here. Reloading discards the entire session.
export function createDemoStorage(today = localCivilDate(new Date())) {
  const records = new Map(sampleApplications(today).map((record) => [record.id, record]));
  const deleted = new WeakMap<DeletedApplication, LocalApplication>();

  function current(id: string, expectedUpdatedAt: string) {
    const record = records.get(id);
    if (!record || record.updatedAt !== expectedUpdatedAt) throw new LocalDataChangedError();
    return record;
  }

  function save(record: LocalApplication) {
    assertUniqueUrl([...records.values()], record);
    records.set(record.id, record);
    return record;
  }

  return {
    demo: true,
    async listApplications() {
      return [...records.values()];
    },
    async createApplication(input: LocalApplicationInput) {
      return save(makeApplication(input));
    },
    async updateApplication(id: string, patch: Partial<LocalApplicationInput>, expectedUpdatedAt: string) {
      const previous = current(id, expectedUpdatedAt);
      return save(applicationWithInput({ ...previous, updatedAt: nextTimestamp(previous.updatedAt) }, patch));
    },
    async deleteApplication(id: string, expectedUpdatedAt: string) {
      const handle = { id };
      deleted.set(handle, current(id, expectedUpdatedAt));
      records.delete(id);
      return handle;
    },
    async restoreApplication(handle: DeletedApplication) {
      const record = deleted.get(handle);
      if (!record) throw new LocalDataChangedError();
      save(record);
      deleted.delete(handle);
      return record;
    },
  };
}
