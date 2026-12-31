type MultiselectMenuOption = {
    id?: number;
    label: string;
    count?: number;
    value: string | number | null;
    destination?: string;
    default?: boolean;
    hidden?: boolean;
    level?: MultiselectMenuOption[];
};
