
class AttendanceEngine:

    def generate_report(
        self,
        registered_students,
        recognized_students,
        uncertain_students=None
    ):

        uncertain_students = uncertain_students or set()

        present = set(recognized_students)

        report = {}

        for student_id in registered_students:

            if student_id in present:
                status = "present"

            elif student_id in uncertain_students:
                status = "needs_review"

            else:
                status = "absence_candidate"

            report[student_id] = {
                "student_id": student_id,
                "status": status
            }

        return report
